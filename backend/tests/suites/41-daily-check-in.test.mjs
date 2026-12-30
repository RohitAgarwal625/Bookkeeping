// Monthly daily check-in: 1 check-in per local calendar day; 7, 14, 21, 28 days and the whole month visited
// in a month each earn 1 Automatic fetch (User.streakFetches, added to the limit).
import { createRequire } from "node:module";
import { check } from "../lib/harness.mjs";

const require = createRequire(import.meta.url);
const { streakFetchesForDays, checkInMilestones } = require("../../dist/lib/limits.js");

export const title = "Daily check-in: days visited per month earn Automatic fetches (7/14/21/28/30)";

const DAY_MS = 24 * 60 * 60 * 1000;
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
/** A DATE column value for "YYYY-MM-DD". */
const dbDay = (s) => new Date(`${s}T00:00:00Z`);

export default async function run({ api, db }) {
  const call = api.call;
  const user = async (name) => {
    const s = await api.login(`checkin41_${name}_${Date.now()}`);
    return { token: s.sessionToken, id: s.user.id, login: s.user };
  };
  const checkIn = (u, localDate) => call("POST", "/api/users/me/check-in", { token: u.token, body: { localDate } });
  const me = async (u) => (await call("GET", "/api/users/me", { token: u.token })).body.user;

  // UTC "today" is always "today" somewhere on Earth, so it is inside the accepted window.
  const now = Date.now();
  const today = ymd(now);
  const [year, month, dom] = today.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dayOf = (d) => `${today.slice(0, 8)}${String(d).padStart(2, "0")}`;
  /** Seed check-ins directly for these days of this month. */
  const seed = (u, days) => db.checkIn.createMany({ data: days.map((d) => ({ userId: u.id, day: dbDay(dayOf(d)) })) });

  // Milestone math (the whole month -> 5 total, a 28-day February max 4).
  const math = (dim) => [0, 6, 7, 13, 14, 21, 28, 29, 30, 31].filter((d) => d <= dim).map((d) => streakFetchesForDays(d, dim)).join();
  check("milestone math, 31-day month: 0,6->0; 7->1; 13->1; 14->2; 21->3; 28->4; 29->4; 30->4; 31->5",
    math(31) === "0,0,1,1,2,3,4,4,4,5", math(31));
  check("milestone math, 30-day month: 29->4; 30->5", math(30) === "0,0,1,1,2,3,4,4,5", math(30));
  check("milestone math, leap February (29): 28->4; 29->5", math(29) === "0,0,1,1,2,3,4,5", math(29));
  check("milestone math, February (28): 28->4 (max 4)", math(28) === "0,0,1,1,2,3,4", math(28));
  check("milestones list: 31 -> 7,14,21,28,31; 30 -> ...,30; 28 -> 7,14,21,28",
    checkInMilestones(31).join() === "7,14,21,28,31" && checkInMilestones(30).join() === "7,14,21,28,30" &&
      checkInMilestones(28).join() === "7,14,21,28");

  // Auth required.
  const noAuth = await call("POST", "/api/users/me/check-in", { body: { localDate: today } });
  check("no session -> 401", noAuth.status === 401, JSON.stringify(noAuth.body));

  // First check-in.
  const ann = await user("ann");
  check("new user: streakFetches 0", ann.login.streakFetches === 0, JSON.stringify(ann.login));
  const first = await checkIn(ann, today);
  const b = first.body;
  check("first check-in -> 200, days [today], earnedNow 0",
    first.status === 200 && JSON.stringify(b.days) === JSON.stringify([dom]) && b.daysVisited === 1 && b.earnedNow === 0 && b.earnedThisMonth === 0,
    JSON.stringify(b));
  check("response: month, daysInMonth, milestones, nextMilestone 7, user",
    b.month === today.slice(0, 7) && b.daysInMonth === daysInMonth && JSON.stringify(b.milestones) === JSON.stringify(checkInMilestones(daysInMonth)) &&
      b.nextMilestone === 7 && b.user?.id === ann.id && b.user.streakFetches === 0,
    JSON.stringify(b));
  check("one CheckIn row stored", (await db.checkIn.count({ where: { userId: ann.id } })) === 1);

  // Idempotent.
  const again = await checkIn(ann, today);
  check("same day twice -> same state, earnedNow 0, still one row",
    again.status === 200 && JSON.stringify(again.body.days) === JSON.stringify([dom]) && again.body.earnedNow === 0 &&
      (await db.checkIn.count({ where: { userId: ann.id } })) === 1,
    JSON.stringify(again.body));

  // Validation.
  const bad = await checkIn(ann, "2026-1-5");
  check("malformed date -> 400", bad.status === 400, JSON.stringify(bad.body));
  const notReal = await checkIn(ann, `${year}-02-30`);
  check("not a real calendar date (Feb 30) -> 400", notReal.status === 400, JSON.stringify(notReal.body));
  const missing = await call("POST", "/api/users/me/check-in", { token: ann.token, body: {} });
  check("missing localDate -> 400", missing.status === 400, JSON.stringify(missing.body));
  const future = await checkIn(ann, ymd(now + 2 * DAY_MS));
  check("date 2 days ahead -> 400 INVALID_CHECK_IN_DATE", future.status === 400 && future.body.error === "INVALID_CHECK_IN_DATE", JSON.stringify(future.body));
  const past = await checkIn(ann, ymd(now - 2 * DAY_MS));
  check("date 2 days ago -> 400 INVALID_CHECK_IN_DATE", past.status === 400 && past.body.error === "INVALID_CHECK_IN_DATE", JSON.stringify(past.body));

  // No backfilling: a day before the latest check-in is not inserted.
  const bea = await user("bea");
  const tomorrow = ymd(now + DAY_MS);
  await db.checkIn.create({ data: { userId: bea.id, day: dbDay(tomorrow) } });
  const back = await checkIn(bea, today);
  check("date before the latest check-in -> 200, not inserted, earnedNow 0",
    back.status === 200 && back.body.earnedNow === 0 && !back.body.days.includes(dom) &&
      (await db.checkIn.count({ where: { userId: bea.id } })) === 1,
    JSON.stringify(back.body));

  // 7th day of the month earns 1 fetch and raises the limit by 1 (needs 6 earlier days this month).
  if (dom >= 7) {
    const cal = await user("cal");
    const before = await me(cal);
    await seed(cal, [dom - 6, dom - 5, dom - 4, dom - 3, dom - 2, dom - 1]);
    // Another user's check-ins don't count.
    const dee = await user("dee");
    await seed(dee, Array.from({ length: dom - 1 }, (_, i) => i + 1));
    const seventh = await checkIn(cal, today);
    check("7th day visited -> earnedNow 1, earnedThisMonth 1, nextMilestone 14",
      seventh.status === 200 && seventh.body.daysVisited === 7 && seventh.body.earnedNow === 1 &&
        seventh.body.earnedThisMonth === 1 && seventh.body.nextMilestone === 14,
      JSON.stringify(seventh.body));
    check("streakFetches 1 and automaticFetchLimit +1",
      seventh.body.user.streakFetches === 1 && seventh.body.user.automaticFetchLimit === before.automaticFetchLimit + 1,
      JSON.stringify(seventh.body.user));
    const repeat = await checkIn(cal, today);
    check("7th day again -> earnedNow 0, streakFetches stays 1",
      repeat.body.earnedNow === 0 && repeat.body.user.streakFetches === 1, JSON.stringify(repeat.body));

    // The streak fetch can be used: limit = 5 free + 1 streak.
    await db.user.update({ where: { id: cal.id }, data: { automaticFetches: 5 } });
    const use = await call("POST", "/api/users/me/automatic-fetches", { token: cal.token });
    check("streak fetch can be used (6th fetch -> 200)", use.status === 200 && use.body.user.automaticFetches === 6, JSON.stringify(use.body));
    const over = await call("POST", "/api/users/me/automatic-fetches", { token: cal.token });
    check("past free + streak -> 403 AUTOMATIC_FETCH_LIMIT", over.status === 403 && over.body.error === "AUTOMATIC_FETCH_LIMIT", JSON.stringify(over.body));

    const d = await me(dee);
    check("seeded rows alone earn nothing (dee streakFetches 0)", d.streakFetches === 0, JSON.stringify(d));
  } else {
    console.log(`    (7-day endpoint checks skipped: today is day ${dom} of the month)`);
  }

  // As many days as this month allows so far: all earlier days seeded, then today.
  const eve = await user("eve");
  const earlier = dom - 1;
  // Earlier months' milestones were already paid; give eve the total for the earlier days.
  await seed(eve, Array.from({ length: earlier }, (_, i) => dom - earlier + i));
  await db.user.update({ where: { id: eve.id }, data: { streakFetches: streakFetchesForDays(earlier, daysInMonth) } });
  const full = await checkIn(eve, today);
  const visited = earlier + 1;
  check(`${visited} days visited -> earnedThisMonth ${streakFetchesForDays(visited, daysInMonth)}, streakFetches matches`,
    full.status === 200 && full.body.daysVisited === visited && full.body.earnedThisMonth === streakFetchesForDays(visited, daysInMonth) &&
      full.body.earnedNow === streakFetchesForDays(visited, daysInMonth) - streakFetchesForDays(earlier, daysInMonth) &&
      full.body.user.streakFetches === streakFetchesForDays(visited, daysInMonth),
    JSON.stringify(full.body));
  if (visited === daysInMonth) {
    check(`whole month (${daysInMonth} days) visited -> ${checkInMilestones(daysInMonth).length} fetches this month, nextMilestone null`,
      full.body.earnedThisMonth === checkInMilestones(daysInMonth).length && full.body.nextMilestone === null, JSON.stringify(full.body));
  }
  if (daysInMonth === 31 && visited === 30) {
    check("31-day month: day 30 -> 4 fetches, nextMilestone 31",
      full.body.earnedThisMonth === 4 && full.body.nextMilestone === 31, JSON.stringify(full.body));
  }

  // GET: the month's calendar without checking in (the app shows it before the user taps today).
  const getCal = (u, localDate) => call("GET", `/api/users/me/check-in?localDate=${encodeURIComponent(localDate)}`, { token: u.token });
  const noAuthGet = await call("GET", `/api/users/me/check-in?localDate=${today}`);
  check("GET no session -> 401", noAuthGet.status === 401, JSON.stringify(noAuthGet.body));
  const gil = await user("gil");
  const empty = await getCal(gil, today);
  check("GET new user -> 200, days [], daysVisited 0, earnedNow 0, nothing stored",
    empty.status === 200 && empty.body.days.length === 0 && empty.body.daysVisited === 0 && empty.body.earnedNow === 0 &&
      empty.body.month === today.slice(0, 7) && empty.body.daysInMonth === daysInMonth &&
      (await db.checkIn.count({ where: { userId: gil.id } })) === 0,
    JSON.stringify(empty.body));
  if (dom >= 7) {
    await seed(gil, [dom - 6, dom - 5, dom - 4, dom - 3, dom - 2, dom - 1]);
    const six = await getCal(gil, today);
    check("GET after 6 seeded days -> daysVisited 6, today not added, streakFetches unchanged",
      six.status === 200 && six.body.daysVisited === 6 && !six.body.days.includes(dom) && six.body.earnedNow === 0 &&
        six.body.user.streakFetches === 0 && (await db.checkIn.count({ where: { userId: gil.id } })) === 6,
      JSON.stringify(six.body));
    const tap = await checkIn(gil, today);
    check("then POST (tap today) -> 7th day earns 1", tap.status === 200 && tap.body.daysVisited === 7 && tap.body.earnedNow === 1, JSON.stringify(tap.body));
    const afterTap = await getCal(gil, today);
    check("GET after the tap -> today ticked, earnedNow 0, earnedThisMonth 1",
      afterTap.body.days.includes(dom) && afterTap.body.earnedNow === 0 && afterTap.body.earnedThisMonth === 1, JSON.stringify(afterTap.body));
  }
  const getBad = await getCal(gil, "2026-1-5");
  check("GET bad date format -> 400 VALIDATION_ERROR", getBad.status === 400 && getBad.body.error === "VALIDATION_ERROR", JSON.stringify(getBad.body));
  const getMissing = await call("GET", "/api/users/me/check-in", { token: gil.token });
  check("GET missing localDate -> 400", getMissing.status === 400, JSON.stringify(getMissing.body));
  const getFuture = await getCal(gil, ymd(now + 2 * DAY_MS));
  check("GET date 2 days ahead -> 400 INVALID_CHECK_IN_DATE", getFuture.status === 400 && getFuture.body.error === "INVALID_CHECK_IN_DATE", JSON.stringify(getFuture.body));

  // The whole month: checked when today is the last day of the month; otherwise the math above covers it.
  if (dom < daysInMonth) console.log(`    (whole-month endpoint check needs the last day of the month; covered by the milestone math)`);
}
