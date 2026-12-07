import { payloadGet } from '$lib/server/payload';
import { buildSEOData } from '$lib/seo';
import { PUBLIC_SITE_URL } from '$env/static/public';
import { is404Error } from '$lib/utils/errors';
import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
  // SvelteKit has already decoded the param; it is the tag text itself.
  const tagName = params.slug;
  // Both values come from the URL and go straight into a Payload query, where a bad
  // page or an unknown sort field is a 400. Fall back to the defaults instead.
  const page = Math.max(1, parseInt(url.searchParams.get('p') || '1') || 1);
  const requestedSort = url.searchParams.get('sort') || '';
  const sort = ['name', '-name'].includes(requestedSort) ? requestedSort : '-createdAt';
  const limit = 24;

  try {
    // Tags are free text on each product (`tags[].tag`); there is no tags collection.
    const tag = { name: tagName, description: '' };

    // Get incense products with this tag from oils-incense collection
    const incenseParams = new URLSearchParams({
      page: page.toString(),
      limit: limit.toString(),
      depth: '2',
      sort: sort,
      'where[tags.tag][equals]': tagName,
      'where[productType][in]': 'incense-pack,sage-bundle,palo-santo',
      'where[publishOnline][equals]': 'true' // Curation gate: only human-approved products
    });

    const incenseProducts = await payloadGet<any>(`/api/oils-incense?${incenseParams.toString()}`);

    if (!incenseProducts.totalDocs) {
      throw error(404, 'Tag not found');
    }

    // TODO: When art, imports, and home decor collections are added, 
    // include them in the search here as well

    // Build breadcrumbs
    const breadcrumbs = [
      { name: 'Home', url: `${PUBLIC_SITE_URL}/` },
      { name: 'Home Goods', url: `${PUBLIC_SITE_URL}/shop/home-goods` },
      { name: tag.name, url: `${PUBLIC_SITE_URL}/shop/home-goods/tags/${encodeURIComponent(tagName)}` }
    ];

    // Set strong edge caching (6 hours) with long stale window (24 hours)
    setHeaders({
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400',
      'Vary': 'Accept-Encoding',
      'x-key': `tag:${encodeURIComponent(tagName)},home-goods-by-tag`
    });

    // Build SEO data
    const seoData = buildSEOData({
      title: `${tag.name} Home Goods`,
      description: `Shop home goods tagged with "${tag.name}". Discover incense, art, and home decor items related to ${tag.name}.`,
      canonical: `${PUBLIC_SITE_URL}/shop/home-goods/tags/${encodeURIComponent(tagName)}`,
      breadcrumbs,
      noIndex: page > 1
    });

    return {
      tag,
      products: incenseProducts.docs || [],
      pagination: {
        page: incenseProducts.page || 1,
        totalPages: incenseProducts.totalPages || 1,
        hasNextPage: incenseProducts.hasNextPage || false,
        hasPrevPage: incenseProducts.hasPrevPage || false,
        totalDocs: incenseProducts.totalDocs || 0
      },
      currentSort: sort,
      seo: seoData
    };
  } catch (err: unknown) {
    if (is404Error(err)) {
      throw err;
    }
    
    console.error('Error loading home goods products by tag:', err);
    
    throw error(500, 'Failed to load tag');
  }
};
