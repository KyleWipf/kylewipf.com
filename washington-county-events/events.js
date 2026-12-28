(function () {
  "use strict";

  var TZ = "America/Denver";
  var WINDOW_DAYS = 14;
  var DATA_URL = "/washington-county-events/events.json";

  var state = {
    events: [],
    lastUpdated: "",
    range: "14",
    query: "",
    city: "all",
    category: "all",
    freeOnly: false,
    view: "list",
    selectedDay: ""
  };

  var els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function denverToday() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
  }

  function parseISODate(iso) {
    var parts = String(iso || "").split("-").map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  }

  function toISODate(date) {
    return date.toISOString().slice(0, 10);
  }

  function addDays(iso, days) {
    var date = parseISODate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return toISODate(date);
  }

  function weekday(iso) {
    return parseISODate(iso).getUTCDay();
  }

  function formatLong(iso) {
    return parseISODate(iso).toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC"
    });
  }

  function formatShort(iso) {
    return parseISODate(iso).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC"
    });
  }

  function formatTime(hhmm) {
    if (!hhmm) return "";
    var bits = hhmm.split(":");
    var hour = Number(bits[0]);
    var minute = bits[1] || "00";
    var suffix = hour >= 12 ? "p.m." : "a.m.";
    var display = hour % 12;
    if (display === 0) display = 12;
    return display + ":" + minute + " " + suffix;
  }

  function windowBounds() {
    var today = denverToday();
    return { start: today, end: addDays(today, WINDOW_DAYS) };
  }

  function rangeBounds() {
    var today = denverToday();
    var window = windowBounds();
    if (state.selectedDay) {
      return { start: state.selectedDay, end: state.selectedDay };
    }
    if (state.range === "today") {
      return { start: today, end: today };
    }
    if (state.range === "7") {
      return { start: today, end: addDays(today, 6) };
    }
    if (state.range === "weekend") {
      var day = weekday(today);
      var saturday;
      if (day === 6) saturday = today;
      else if (day === 0) saturday = addDays(today, -1);
      else saturday = addDays(today, 6 - day);
      var sunday = addDays(saturday, 1);
      if (saturday < window.start) saturday = window.start;
      if (sunday > window.end) sunday = window.end;
      return { start: saturday, end: sunday };
    }
    return window;
  }

  function datesBetween(start, end) {
    var dates = [];
    var cursor = start;
    while (cursor <= end) {
      dates.push(cursor);
      cursor = addDays(cursor, 1);
    }
    return dates;
  }

  function eventOccursOn(event, iso) {
    if (iso < event.startDate || iso > event.endDate) return false;
    if (Array.isArray(event.daysOfWeek) && event.daysOfWeek.length) {
      return event.daysOfWeek.indexOf(weekday(iso)) !== -1;
    }
    return true;
  }

  function eventOverlaps(event, start, end) {
    var dates = datesBetween(start, end);
    for (var i = 0; i < dates.length; i += 1) {
      if (eventOccursOn(event, dates[i])) return true;
    }
    return false;
  }

  function inRollingWindow(event) {
    var window = windowBounds();
    return eventOverlaps(event, window.start, window.end);
  }

  function matchesQuery(event, query) {
    if (!query) return true;
    var haystack = [
      event.title,
      event.venue,
      event.city,
      event.category,
      event.summary,
      event.address
    ].join(" ").toLowerCase();
    return haystack.indexOf(query) !== -1;
  }

  function filteredEvents() {
    var bounds = rangeBounds();
    var query = state.query.trim().toLowerCase();
    return state.events.filter(function (event) {
      if (!inRollingWindow(event)) return false;
      if (!eventOverlaps(event, bounds.start, bounds.end)) return false;
      if (state.city !== "all" && event.city !== state.city) return false;
      if (state.category !== "all" && event.category !== state.category) return false;
      if (state.freeOnly && !event.isFree) return false;
      return matchesQuery(event, query);
    }).sort(function (a, b) {
      if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
      return String(a.startTime || "99:99").localeCompare(String(b.startTime || "99:99"));
    });
  }

  function timeLabel(event) {
    if (event.allDay && !event.startTime) return "All day";
    var start = formatTime(event.startTime);
    var end = formatTime(event.endTime);
    if (start && end) return start + " – " + end;
    if (start) return start;
    return "Time TBA";
  }

  function dateLabel(event) {
    if (event.startDate === event.endDate) return formatShort(event.startDate);
    return formatShort(event.startDate) + " – " + formatShort(event.endDate);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function googleCalendarUrl(event) {
    var start;
    var end;
    if (event.allDay || !event.startTime) {
      start = event.startDate.replace(/-/g, "");
      end = addDays(event.endDate, 1).replace(/-/g, "");
    } else {
      start = event.startDate.replace(/-/g, "") + "T" + event.startTime.replace(":", "") + "00";
      var endDate = event.endDate || event.startDate;
      var endTime = event.endTime || event.startTime;
      end = endDate.replace(/-/g, "") + "T" + endTime.replace(":", "") + "00";
    }
    var params = new URLSearchParams({
      action: "TEMPLATE",
      text: event.title,
      dates: start + "/" + end,
      details: event.summary + "\n\n" + event.url,
      location: event.address || event.venue,
      ctz: TZ
    });
    return "https://calendar.google.com/calendar/render?" + params.toString();
  }

  function icsStamp(event) {
    if (event.allDay || !event.startTime) {
      return {
        start: "DTSTART;VALUE=DATE:" + event.startDate.replace(/-/g, ""),
        end: "DTEND;VALUE=DATE:" + addDays(event.endDate, 1).replace(/-/g, "")
      };
    }
    var endDate = event.endDate || event.startDate;
    var endTime = event.endTime || event.startTime;
    return {
      start: "DTSTART;TZID=" + TZ + ":" + event.startDate.replace(/-/g, "") + "T" + event.startTime.replace(":", "") + "00",
      end: "DTEND;TZID=" + TZ + ":" + endDate.replace(/-/g, "") + "T" + endTime.replace(":", "") + "00"
    };
  }

  function downloadIcs(event) {
    var stamp = icsStamp(event);
    var ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//kylewipf.com//Washington County Events//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      "UID:" + event.id + "@kylewipf.com",
      stamp.start,
      stamp.end,
      "SUMMARY:" + event.title.replace(/\n/g, " "),
      "DESCRIPTION:" + (event.summary + " " + event.url).replace(/\n/g, " "),
      "LOCATION:" + (event.address || event.venue).replace(/\n/g, " "),
      "URL:" + event.url,
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
    var blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    var link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = event.id + ".ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  function cardHtml(event, occurrenceDate) {
    var when = occurrenceDate ? formatShort(occurrenceDate) : dateLabel(event);
    return (
      '<article class="event-card" data-event-id="' + escapeHtml(event.id) + '">' +
        '<div class="event-meta">' +
          '<span class="event-when">' + escapeHtml(when) + " · " + escapeHtml(timeLabel(event)) + "</span>" +
          '<span class="cost-badge' + (event.isFree ? " is-free" : "") + '">' + escapeHtml(event.cost) + "</span>" +
        "</div>" +
        "<h3>" + escapeHtml(event.title) + "</h3>" +
        '<p class="event-place">' + escapeHtml(event.venue) + " · " + escapeHtml(event.city) + "</p>" +
        '<p class="event-summary">' + escapeHtml(event.summary) + "</p>" +
        '<div class="event-actions">' +
          '<a class="text-link" href="' + escapeHtml(event.url) + '" target="_blank" rel="noopener noreferrer">Event details</a>' +
          '<a class="text-link" href="' + escapeHtml(googleCalendarUrl(event)) + '" target="_blank" rel="noopener noreferrer">Google Calendar</a>' +
          '<button type="button" class="text-btn" data-ics="' + escapeHtml(event.id) + '">Download .ics</button>' +
        "</div>" +
      "</article>"
    );
  }

  function renderList(events) {
    var bounds = rangeBounds();
    var dates = datesBetween(bounds.start, bounds.end);
    var html = "";
    dates.forEach(function (iso) {
      var dayEvents = events.filter(function (event) { return eventOccursOn(event, iso); });
      if (!dayEvents.length) return;
      html += '<section class="day-group"><h2>' + escapeHtml(formatLong(iso)) + "</h2><hr class=\"gold-rule\">";
      dayEvents.forEach(function (event) {
        html += cardHtml(event, iso);
      });
      html += "</section>";
    });
    els.list.innerHTML = html;
  }

  function renderCalendar() {
    var window = windowBounds();
    var dates = datesBetween(window.start, window.end);
    var visible = filteredEvents();
    var html = dates.map(function (iso) {
      var count = visible.filter(function (event) { return eventOccursOn(event, iso); }).length;
      var selected = state.selectedDay === iso ? " is-selected" : "";
      var today = iso === window.start ? " is-today" : "";
      return (
        '<button type="button" class="cal-day' + selected + today + '" data-day="' + iso + '">' +
          '<span class="cal-dow">' + parseISODate(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) + "</span>" +
          '<span class="cal-num">' + Number(iso.slice(-2)) + "</span>" +
          '<span class="cal-count">' + (count ? count + (count === 1 ? " event" : " events") : "None") + "</span>" +
        "</button>"
      );
    }).join("");
    els.calendar.innerHTML = html;
  }

  function updateStructuredData(events) {
    var script = $("event-jsonld");
    if (!script) return;
    var items = events.slice(0, 30).map(function (event, index) {
      var start = event.startTime ? event.startDate + "T" + event.startTime + ":00-07:00" : event.startDate;
      var endDate = event.endDate || event.startDate;
      var end = event.endTime ? endDate + "T" + event.endTime + ":00-07:00" : endDate;
      return {
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "Event",
          name: event.title,
          startDate: start,
          endDate: end,
          eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
          eventStatus: "https://schema.org/EventScheduled",
          location: {
            "@type": "Place",
            name: event.venue,
            address: event.address
          },
          description: event.summary,
          url: event.url,
          isAccessibleForFree: !!event.isFree
        }
      };
    });
    script.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Next 14 Days in Washington County",
      url: "https://kylewipf.com/washington-county-events/",
      description: "Searchable calendar of verified events across Washington County, Utah for the next 14 days.",
      isPartOf: { "@id": "https://kylewipf.com/#website" },
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: items.length,
        itemListElement: items
      }
    });
  }

  function render() {
    var events = filteredEvents();
    var window = windowBounds();
    els.windowLabel.textContent = formatShort(window.start) + " – " + formatShort(window.end);
    els.count.textContent = events.length === 1 ? "1 event" : events.length + " events";
    els.empty.hidden = events.length !== 0;
    els.list.hidden = state.view !== "list" || events.length === 0;
    els.calendarWrap.hidden = state.view !== "calendar";
    if (state.view === "calendar") {
      renderCalendar();
      if (state.selectedDay) {
        els.list.hidden = events.length === 0;
        renderList(events);
      } else {
        els.list.hidden = true;
      }
    } else if (events.length) {
      renderList(events);
    } else {
      els.list.innerHTML = "";
    }
    document.querySelectorAll("[data-range]").forEach(function (btn) {
      btn.classList.toggle("is-active", !state.selectedDay && btn.getAttribute("data-range") === state.range);
    });
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-view") === state.view);
    });
    updateStructuredData(events);
  }

  function clearFilters() {
    state.range = "14";
    state.query = "";
    state.city = "all";
    state.category = "all";
    state.freeOnly = false;
    state.selectedDay = "";
    els.search.value = "";
    els.city.value = "all";
    els.category.value = "all";
    els.free.checked = false;
    render();
  }

  function bind() {
    els.search.addEventListener("input", function () {
      state.query = els.search.value;
      render();
    });
    els.city.addEventListener("change", function () {
      state.city = els.city.value;
      render();
    });
    els.category.addEventListener("change", function () {
      state.category = els.category.value;
      render();
    });
    els.free.addEventListener("change", function () {
      state.freeOnly = els.free.checked;
      render();
    });
    els.clear.addEventListener("click", clearFilters);
    document.querySelectorAll("[data-range]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.range = btn.getAttribute("data-range");
        state.selectedDay = "";
        render();
      });
    });
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.view = btn.getAttribute("data-view");
        if (state.view === "list") state.selectedDay = "";
        render();
      });
    });
    els.calendar.addEventListener("click", function (event) {
      var btn = event.target.closest("[data-day]");
      if (!btn) return;
      var day = btn.getAttribute("data-day");
      state.selectedDay = state.selectedDay === day ? "" : day;
      render();
    });
    els.list.addEventListener("click", function (event) {
      var btn = event.target.closest("[data-ics]");
      if (!btn) return;
      var id = btn.getAttribute("data-ics");
      var match = state.events.filter(function (item) { return item.id === id; })[0];
      if (match) downloadIcs(match);
    });
  }

  function showError(message) {
    els.status.hidden = false;
    els.status.textContent = message;
    els.empty.hidden = false;
    els.empty.textContent = "Events could not be loaded right now. Please check back shortly.";
  }

  function init() {
    els.search = $("event-search");
    els.city = $("event-city");
    els.category = $("event-category");
    els.free = $("event-free");
    els.clear = $("clear-filters");
    els.count = $("results-count");
    els.list = $("event-list");
    els.calendar = $("calendar-grid");
    els.calendarWrap = $("calendar-view");
    els.empty = $("empty-state");
    els.status = $("load-status");
    els.windowLabel = $("window-label");
    els.updated = $("last-updated");
    bind();

    fetch(DATA_URL, { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("Could not load events");
        return response.json();
      })
      .then(function (data) {
        state.events = Array.isArray(data.events) ? data.events : [];
        state.lastUpdated = data.lastUpdated || "";
        if (state.lastUpdated) {
          var updated = new Date(state.lastUpdated);
          els.updated.textContent = "Last updated " + updated.toLocaleString("en-US", {
            timeZone: TZ,
            month: "long",
            day: "numeric",
            year: "numeric"
          });
        }
        els.status.hidden = true;
        render();
      })
      .catch(function () {
        showError("The events calendar could not be loaded.");
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
