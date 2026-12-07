import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// There is no tag index: tags are free text on each book (`tags[].tag`), not a
// collection, and this route has no page component. Individual tag pages live at
// /shop/books/tags/[slug]; the index (linked from their breadcrumbs) sends shoppers
// to the main books listing. Temporary so a real tag index can reclaim the URL.
export const load: PageServerLoad = () => {
  redirect(307, '/shop/books');
};
