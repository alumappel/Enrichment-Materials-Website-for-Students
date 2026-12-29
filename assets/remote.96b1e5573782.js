import { site } from './site.0f9407433e19.js';
import { fetchJson } from './core.7afeeec32df5.js';

export class ConflictError extends Error {
  constructor(latest) {
    super('התוכן השתנה מאז הטעינה. בדקי את הגרסה העדכנית לפני שמירה נוספת.');
    this.latest = latest;
  }
}
async function content(options = {}) {
  const response = await fetch('/api/content', { cache: 'no-store', redirect: 'manual', ...options });
  if (response.status === 409) throw new ConflictError(await response.json());
  if ([0,401,403].includes(response.status)) throw new Error('נדרשת כניסה מחדש. פתחי את העורך בלשונית נוספת וחזרי לכאן כדי לנסות שוב.');
  if (!response.ok) throw new Error('לא התקבל אישור מהשרת. בדקי את החיבור ונסי שוב.');
  return response.json();
}
export const remote = {
  config: site,
  read: () => content(),
  publish(change, sha, stage) {
    stage('בודקת את הגרסה ומפרסמת');
    return content({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ change, sha }) });
  },
  async publicationStatus(revision) {
    try {
      const data = await fetchJson(site.pagesUrl + site.path, { signal: AbortSignal.timeout(12000) });
      if (data.revision === revision) return { state: 'published', text: 'פורסם באתר' };
    } catch { /* Retry on the next poll. */ }
    return { state: 'pending', text: 'נשמר ב־GitHub. הפרסום באתר טרם אומת.' };
  }
};
