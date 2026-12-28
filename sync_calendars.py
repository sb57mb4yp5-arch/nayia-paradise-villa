"""Calendar sync for Nayia Paradise Villa. Runs on GitHub every 5 minutes, and straight away whenever the
family booking calendar changes (see sync-calendars.yml and family-calendar-script.gs).

Reads:
  * ICAL_FEEDS, a private GitHub secret: one agency per line, "Name https://its-ical-export-link".
    The links stay secret because they let anyone read the calendar.
  * FAMILY_DATES (only when the family's Google script starts the run): the family calendar's bookings as
    dates only, [["2027-07-01","2027-07-08"], ...]. Saved to family-dates.json, which later runs reuse.
    Only dates ever arrive here: guest names, phone numbers and notes stay in Google Calendar.
  * agency-stays.json (optional): {"Booking.com": [["2027-04-03","2027-04-13"]]}, stays known to belong to an
    agency although its export doesn't list them (yet), so they aren't sent back to it.
  * direct-bookings.txt in the repository (optional, older method): "2027-07-01 2027-07-08" per line.

Writes (all public, dates only, no guest details):
  * availability.json        booked nights for the website's calendar
  * calendar.ics             every booking, for any agency without its own file below
  * calendar-<name>.ics      every booking except that agency's own, for that agency to import. For the agencies named
                             in agency-stays.json, their own stays are left out even when the family calendar lists them too: Booking.com drops
                             from its export any dates that come back to it from an imported calendar.
  * calendar-state.json      each source's last good dates, so a failed download keeps the old dates

A cancelled stay is freed on the next run. Only when a calendar goes from having coming stays to none at all is it
double-checked first: its last dates stay blocked, with ok = false, until it has been empty for EMPTY_HOURS. Then
they are freed too, with nothing to do by hand.

Only Python's standard library is used.
"""
import json, os, re, sys, urllib.request
from datetime import date, datetime, timedelta, timezone

STATE = "calendar-state.json"
KEEP_PAST_DAYS = 2


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "agency"


def parse_ics(text):
    """Return (arrival, departure) date pairs from an iCal file (all-day or timed events)."""
    text = re.sub(r"\r?\n[ \t]", "", text)  # unfold long lines
    out = []
    for ev in re.findall(r"BEGIN:VEVENT(.*?)END:VEVENT", text, re.S):
        if re.search(r"^STATUS:CANCELLED", ev, re.M):
            continue
        def get(key):
            m = re.search(rf"^{key}[^:\n]*:(\d{{8}})", ev, re.M)
            return datetime.strptime(m.group(1), "%Y%m%d").date() if m else None
        a, d = get("DTSTART"), get("DTEND")
        if a and not d:
            d = a + timedelta(days=1)
        if a and d and d > a:
            out.append((a, d))
    return out


def is_family(name):
    return name.lower().startswith(("family", "owner", "direct"))


FAMILY = "family-dates.json"
EMPTY = "came back empty; its last dates are freed if it is still empty after 2 hours"
EMPTY_HOURS = 2


def clean_pairs(data):
    """Keep only well-formed [arrival, departure] date pairs; anything else is dropped."""
    out = []
    for item in data if isinstance(data, list) else []:
        if (isinstance(item, list) and len(item) == 2 and all(isinstance(x, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", x) for x in item)):
            try:
                a, d = date.fromisoformat(item[0]), date.fromisoformat(item[1])
            except ValueError:
                continue
            if d > a and (d - a).days <= 366:
                out.append((a, d))
    return out


def coming(ranges):
    """The stays that haven't ended yet."""
    return [(a, d) for a, d in ranges if d > date.today()]


def still_checking(since):
    """True while a calendar that turned empty at `since` hasn't been empty long enough to be believed."""
    return datetime.now(timezone.utc) - datetime.fromisoformat(since) < timedelta(hours=EMPTY_HOURS)


def read_family():
    """(dates, problem) of the family calendar: new dates sent by the Google script, otherwise the last saved ones."""
    saved, since = None, None
    if os.path.exists(FAMILY):
        data = json.load(open(FAMILY))
        saved, since = merge(clean_pairs(data.get("booked"))), data.get("empty_since")
    before = (saved, since)
    sent = os.environ.get("FAMILY_DATES", "").strip()
    if sent and sent != "null":
        try:
            pairs = clean_pairs(json.loads(sent))
        except ValueError:
            pairs = None
            print("WARNING: the family calendar sent something unreadable; keeping the last saved dates", file=sys.stderr)
        if pairs is not None:
            if coming(saved or []) and not coming(pairs):
                since = since or datetime.now(timezone.utc).isoformat(timespec="seconds")
            else:
                saved, since = merge(pairs), None
    if since and not still_checking(since):
        saved, since = [], None  # empty for long enough: the bookings really are gone
    if (saved, since) != before:
        json.dump({"booked": [[a.isoformat(), d.isoformat()] for a, d in saved],
                   **({"empty_since": since} if since else {})}, open(FAMILY, "w"), indent=1)
    if since:
        print(f"WARNING: Family {EMPTY}", file=sys.stderr)
    return saved, EMPTY if since else None


HEARTBEAT_HOURS = 6


def write_availability(booked, report):
    """Rewrite availability.json only when the dates or sources changed, or every few hours as a sign of life.
    This keeps GitHub from saving (and rebuilding the website) on every 5-minute run."""
    now = datetime.now(timezone.utc)
    try:
        old = json.load(open("availability.json"))
        last = datetime.strptime(old["updated"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        if old.get("booked") == booked and old.get("sources") == report and now - last < timedelta(hours=HEARTBEAT_HOURS):
            return
    except (OSError, ValueError, KeyError, TypeError):
        pass
    json.dump({"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "booked": booked, "sources": report},
              open("availability.json", "w"), indent=1)


def merge(ranges):
    out = []
    for a, d in sorted(ranges):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], d))
        else:
            out.append((a, d))
    return out


def without(ranges, own):
    """The given ranges with every night in `own` taken out."""
    skip = {a + timedelta(days=i) for a, d in own for i in range((d - a).days)}
    nights = [a + timedelta(days=i) for a, d in ranges for i in range((d - a).days)]
    return [(n, n + timedelta(days=1)) for n in nights if n not in skip]


def known_stays():
    try:
        data = json.load(open("agency-stays.json"))
        return {name: clean_pairs(pairs) for name, pairs in data.items()} if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def ics(ranges, name):
    now = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nayia Paradise Villa//Calendar sync//EN",
             "CALSCALE:GREGORIAN", "METHOD:PUBLISH", f"X-WR-CALNAME:Nayia Paradise Villa ({name})"]
    for a, d in ranges:
        lines += ["BEGIN:VEVENT", f"UID:{a:%Y%m%d}-{d:%Y%m%d}@nayia-paradise-villa", f"DTSTAMP:{a:%Y%m%d}T000000Z",
                  f"DTSTART;VALUE=DATE:{a:%Y%m%d}", f"DTEND;VALUE=DATE:{d:%Y%m%d}",
                  "SUMMARY:Not available", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


def main():
    today = date.today()
    cutoff = today - timedelta(days=KEEP_PAST_DAYS)
    state = json.load(open(STATE)) if os.path.exists(STATE) else {}
    sources, report = {}, []
    known = known_stays()
    waiting, empty_since = state.get("empty_since", {}), {}

    for line in os.environ.get("ICAL_FEEDS", "").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, _, url = line.rpartition(" ")
        name = name.strip() or "Agency"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "calendar-sync"})
            text = urllib.request.urlopen(req, timeout=40).read().decode("utf-8", "replace")
            if "BEGIN:VCALENDAR" not in text:
                raise ValueError("not a calendar file")
            got = parse_ics(text)
            sources[name] = [(a, d) for a, d in got if d > cutoff]
            old = [(date.fromisoformat(a), date.fromisoformat(d)) for a, d in state.get(name, [])]
            problem = None
            if not coming(sources[name]):
                since = waiting.get(name) or datetime.now(timezone.utc).isoformat(timespec="seconds")
                if coming(old) and still_checking(since):
                    sources[name], problem, empty_since[name] = old, EMPTY, since
                elif coming(known.get(name, [])):
                    problem = "lists no bookings, although it has known stays"
            report.append({"name": name, "ok": not problem, "bookings": len(sources[name]),
                           **({"problem": problem} if problem else {})})
            if problem:
                print(f"WARNING: {name} {problem}", file=sys.stderr)
        except Exception as err:  # keep the last good dates so a hiccup never frees booked nights
            err = re.sub(r"\S*(https?:|www\.|\.com|\.ics)\S*", "[link hidden]", str(err))  # the links are private
            old = state.get(name, [])
            if name in waiting:
                empty_since[name] = waiting[name]
            sources[name] = [(date.fromisoformat(a), date.fromisoformat(d)) for a, d in old]
            report.append({"name": name, "ok": False, "bookings": len(old), "problem": err[:120]})
            print(f"WARNING: could not read {name}: {err}", file=sys.stderr)

    if not report:
        # No agency links yet: publishing now would show every night as free while the agencies have real
        # bookings. Keep the website's "couldn't load" message until at least one agency is connected.
        read_family()  # still keep any family dates that were sent, ready for later
        for f, empty in ((STATE, "{}"), ("calendar.ics", ics([], "all bookings"))):
            if not os.path.exists(f):
                open(f, "w", newline="").write(empty)
        print("No agency calendar links yet (ICAL_FEEDS is empty), so the website calendar was not updated.")
        return

    direct = []
    if os.path.exists("direct-bookings.txt"):
        for n, line in enumerate(open("direct-bookings.txt", encoding="utf-8"), 1):
            line = line.split("#", 1)[0].strip()
            if not line:
                continue
            found = re.findall(r"\d{4}-\d{2}-\d{2}", line)
            if len(found) < 2 or found[1] <= found[0]:
                print(f"WARNING: direct-bookings.txt line {n} skipped (needs arrival and departure dates)", file=sys.stderr)
                continue
            direct.append((date.fromisoformat(found[0]), date.fromisoformat(found[1])))
    sources["Direct"] = [(a, d) for a, d in direct if d > cutoff]
    report.append({"name": "Direct", "ok": True, "bookings": len(sources["Direct"])})

    family, problem = read_family()
    if family is not None:
        sources["Family"] = [(a, d) for a, d in family if d > cutoff]
        report.append({"name": "Family", "ok": not problem, "bookings": len(sources["Family"]),
                       **({"problem": problem} if problem else {})})

    everything = merge([r for rs in sources.values() for r in rs])
    write_availability([[a.isoformat(), d.isoformat()] for a, d in everything], report)
    open("calendar.ics", "w", newline="").write(ics(everything, "all bookings"))
    for name in sources:
        if name == "Direct" or is_family(name):
            continue  # the family calendar and the direct list don't import anything back
        # For agencies named in agency-stays.json: only the family's and direct list's copies of this agency's stays are left out. Dates booked on another
        # agency always stay in.
        own = sources[name] + known[name] if name in known else []
        others = merge([r for n, rs in sources.items() if n != name
                        for r in (without(rs, own) if n == "Direct" or is_family(n) else rs)])
        open(f"calendar-{slug(name)}.ics", "w", newline="").write(ics(others, f"for {name}"))
    new = {n: [[a.isoformat(), d.isoformat()] for a, d in rs] for n, rs in sources.items() if n not in ("Direct", "Family")}
    if empty_since:
        new["empty_since"] = empty_since
    json.dump(new, open(STATE, "w"), indent=1)
    print(f"{len(everything)} booked periods from {len(sources)} sources.")
    for r in report:
        print(f"  {r['name']}: {'ok' if r['ok'] else 'PROBLEM: ' + r['problem']} ({r['bookings']})")


if __name__ == "__main__":
    main()
