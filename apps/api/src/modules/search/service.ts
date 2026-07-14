import { Issue, type IssueDoc } from '../issues/model.js';

/**
 * §6 search — Mongo text index today, behind this service abstraction so
 * Atlas Search can replace the implementation without API changes.
 */
export async function searchIssues(q: string, limit: number): Promise<IssueDoc[]> {
  return Issue.find(
    { $text: { $search: q }, deletedAt: null },
    { score: { $meta: 'textScore' } },
  )
    .sort({ score: { $meta: 'textScore' } })
    .limit(limit);
}
