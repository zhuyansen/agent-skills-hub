/**
 * The two star counts on a tested /best/ page, each saying which it is (2026-12-05). The summary at the
 * top shows today's count; the test section shows the count recorded on the day of the test, which can
 * be months older: ppt-master read ★82.4k at the top and ★57,780 in the test, taste-skill ★125.6k and
 * ★93,722, neither labelled.
 */
const fmt = (n) => (n || 0).toLocaleString("en-US");

/** "★ 82.5k today", from a count already shortened by starsK. */
export function todayStars(k) {
  return [`★ ${k} today`, `今日 ★ ${k}`];
}

/** "★ 57,780 on test day, 2026-10-07". */
export function testDayStars(stars, date) {
  return [`★ ${fmt(stars)} on test day, ${date}`, `★ ${fmt(stars)}（实测当天 ${date}）`];
}

/** A results table's name column, labelled: "Skill · ★ on test day". */
export function withStarLabel([en, zh]) {
  return [`${en} · ★ on test day`, `${zh}（★ 为实测当天）`];
}
