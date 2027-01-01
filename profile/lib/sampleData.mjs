/**
 * Deterministic sample GitHub data used only when profile/data/github.json is absent.
 */
export function getSampleGithubData(username) {
  const weeks = [];
  const end = new Date('2026-12-31T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 52 * 7 + 1);

  let seed = 42;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let totalContributions = 0;
  const cursor = new Date(start);

  for (let w = 0; w < 52; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      const iso = cursor.toISOString().slice(0, 10);
      // Create a realistic streak in weeks 28..31
      let count = 0;
      if (w >= 28 && w <= 30) {
        count = 2 + Math.floor(nextRand() * 6);
      } else if (w === 51 && d >= 4) {
        count = 3 + Math.floor(nextRand() * 4);
      } else {
        const r = nextRand();
        if (r > 0.38) {
          count = 1 + Math.floor(Math.pow(nextRand(), 1.8) * 10);
        }
      }
      totalContributions += count;
      contributionDays.push({
        date: iso,
        contributionCount: count,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push({ contributionDays });
  }

  return {
    isSample: true,
    username,
    stats: {
      commits: 342,
      pullRequests: 28,
      issues: 14,
      stars: 47,
      repos: 12,
      followers: 19,
    },
    languages: [
      { name: 'JavaScript', color: '#f1e05a', size: 42000, percent: 42 },
      { name: 'TypeScript', color: '#3178c6', size: 24000, percent: 24 },
      { name: 'HTML', color: '#e34c26', size: 16000, percent: 16 },
      { name: 'CSS', color: '#563d7c', size: 10000, percent: 10 },
      { name: 'Python', color: '#3572A5', size: 8000, percent: 8 },
    ],
    calendar: {
      totalContributions,
      weeks,
    },
  };
}
