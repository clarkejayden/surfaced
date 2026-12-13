import assert from "node:assert/strict";
import { test } from "node:test";
import { GROUPS } from "./quad-chatgpt-listings.js";

test("listing channels pick only pages Quad could realistically get onto", () => {
  const yes: Record<string, string[]> = {
    council: [
      "https://studentcouncil.college.columbia.edu/content/student-group-resources",
      "https://esc.studentgroups.columbia.edu/content/student-life-0",
      "https://studentgroups.columbia.edu/",
    ],
    directory: ["https://abc.studentgroups.columbia.edu/content/current-groups", "https://igb.studentgroups.columbia.edu/content/current-igb-student-groups"],
    club: ["https://columbiawm.org/recruitment", "https://www.cfigcolumbia.com/", "https://linktr.ee/runcolumbia"],
    guide: ["https://www.hercampus.com/school/columbia-barnard/how-to-find-clubs-events-on-campus/"],
    official: [
      "https://news.columbia.edu/news/guide-columbia-student-clubs-and-how-get-involved",
      "https://universitylife.columbia.edu/content/get-involved",
      "https://www.gs.columbia.edu/content/student-organizations",
    ],
  };
  for (const [g, urls] of Object.entries(yes)) for (const u of urls) assert.ok(GROUPS[g]!(u), `${g} ${u}`);
  const no = [
    "https://columbia.wat2do.io/events", "https://lionhub.columbia.edu/club_signup", "https://apps.apple.com/us/app/columbia-lionhub/id6789559102",
    "https://play.google.com/store/apps/details?id=com.novalsys.columbia", "https://studentcouncil.college.columbia.edu/content/columbia-university-events-students",
    "https://linktr.ee/someone", "https://registrar.columbia.edu/content/academic-calendar", "https://joinquad.ai/", "https://universitylife.columbia.edu/",
    "https://abc.studentgroups.columbia.edu/news/welcome-back-abc-student-group-leaders", "https://consulting.studentgroups.columbia.edu/content/faqs",
    "https://universitylife.columbia.edu/news/university-life-weekly-low-lounge-happening-today",
  ];
  for (const u of no) for (const [g, match] of Object.entries(GROUPS)) assert.ok(!match(u), `${g} ${u}`);
});
