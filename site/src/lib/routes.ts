// The site's pages (§4.1). Slugs stay English in every language.
export const SLUGS = ['', 'office', 'members-app', 'security', 'get-started', 'demo', 'demo/thanks', 'demo/check', 'download', 'about', 'contact', 'privacy', 'child-safety'] as const
export type Slug = (typeof SLUGS)[number]
