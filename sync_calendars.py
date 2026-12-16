"""Calendar sync for Nayia Paradise Villa. Runs on GitHub every 2 hours (see sync-calendars.yml).

Reads:
  * ICAL_FEEDS, a private GitHub secret: one calendar per line, "Name https://its-ical-link".
    One line per agency (Airbnb, Booking.com, ...) plus one line starting with "Family" for the family's
    private Google Calendar of direct bookings. The links stay secret because they let anyone read the calendar.
    Only dates are ever taken from any calendar: guest names, phone numbers and notes are never written anywhere.
  * direct-bookings.txt in the repository (optional, older method): "2027-07-01 2027-07-08" per line.

Writes (all public, dates only, no guest details):
  * availability.json        booked nights for the website's calendar
  * calendar.ics             every booking, for any agency without its own file below
  * calendar-<name>.ics      every booking except that agency's own, for that agency to import
  * calendar-state.json      each source's last good dates, so a failed download keeps the old dates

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


def merge(ranges):
    out = []
    for a, d in sorted(ranges):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], d))
        else:
            out.append((a, d))
    return out


def ics(ranges, name):
    now = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nayia Paradise Villa//Calendar sync//EN",
             "CALSCALE:GREGORIAN", "METHOD:PUBLISH", f"X-WR-CALNAME:Nayia Paradise Villa ({name})"]
    for a, d in ranges:
        lines += ["BEGIN:VEVENT", f"UID:{a:%Y%m%d}-{d:%Y%m%d}@nayia-paradise-villa", f"DTSTAMP:{now}",
                  f"DTSTART;VALUE=DATE:{a:%Y%m%d}", f"DTEND;VALUE=DATE:{d:%Y%m%d}",
                  "SUMMARY:Not available", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


def main():
    today = date.today()
    cutoff = today - timedelta(days=KEEP_PAST_DAYS)
    state = json.load(open(STATE)) if os.path.exists(STATE) else {}
    sources, report = {}, []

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
            report.append({"name": name, "ok": True, "bookings": len(sources[name])})
        except Exception as err:  # keep the last good dates so a hiccup never frees booked nights
            err = re.sub(r"\S*(https?:|www\.|\.com|\.ics)\S*", "[link hidden]", str(err))  # the links are private
            old = state.get(name, [])
            sources[name] = [(date.fromisoformat(a), date.fromisoformat(d)) for a, d in old]
            report.append({"name": name, "ok": False, "bookings": len(old), "problem": err[:120]})
            print(f"WARNING: could not read {name}: {err}", file=sys.stderr)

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

    everything = merge([r for rs in sources.values() for r in rs])
    json.dump({"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "booked": [[a.isoformat(), d.isoformat()] for a, d in everything],
               "sources": report}, open("availability.json", "w"), indent=1)
    open("calendar.ics", "w", newline="").write(ics(everything, "all bookings"))
    for name in sources:
        if name == "Direct" or is_family(name):
            continue  # the family calendar and the direct list don't import anything back
        others = merge([r for n, rs in sources.items() if n != name for r in rs])
        open(f"calendar-{slug(name)}.ics", "w", newline="").write(ics(others, f"for {name}"))
    json.dump({n: [[a.isoformat(), d.isoformat()] for a, d in rs] for n, rs in sources.items() if n != "Direct"},
              open(STATE, "w"), indent=1)
    print(f"{len(everything)} booked periods from {len(sources)} sources.")
    for r in report:
        print(f"  {r['name']}: {'ok' if r['ok'] else 'FAILED, kept last known dates'} ({r['bookings']})")


if __name__ == "__main__":
    main()
