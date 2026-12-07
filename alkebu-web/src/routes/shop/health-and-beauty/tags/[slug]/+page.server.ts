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

    // Get products with this tag from both wellness-lifestyle and oils-incense (oils only)
    let allProducts = [];
    let totalDocs = 0;

    // Search wellness-lifestyle collection
    const wellnessParams = new URLSearchParams({
      page: page.toString(),
      limit: Math.ceil(limit / 2).toString(),
      depth: '2',
      sort: sort,
      'where[tags.tag][equals]': tagName,
      'where[publishOnline][equals]': 'true' // Curation gate: only human-approved products
    });

    const wellnessProducts = await payloadGet<any>(`/api/wellness-lifestyle?${wellnessParams.toString()}`);
    // Record each doc's origin collection: the grid mixes two collections and
    // ProductCard needs to know which one to resolve pricing/inventory against.
    // (Not `productType`: oils-incense docs already have a field of that name.)
    allProducts = [
      ...(wellnessProducts.docs || []).map((doc: any) => ({ ...doc, sourceCollection: 'wellness-lifestyle' }))
    ];
    totalDocs += wellnessProducts.totalDocs || 0;

    // Search oils-incense collection (only oils, not incense)
    const oilsParams = new URLSearchParams({
      page: page.toString(),
      limit: Math.ceil(limit / 2).toString(),
      depth: '2',
      sort: sort,
      'where[tags.tag][equals]': tagName,
      'where[productType][equals]': 'fragrance-oil',
      'where[publishOnline][equals]': 'true' // Curation gate: only human-approved products
    });

    const oilProducts = await payloadGet<any>(`/api/oils-incense?${oilsParams.toString()}`);
    allProducts = [
      ...allProducts,
      ...(oilProducts.docs || []).map((doc: any) => ({ ...doc, sourceCollection: 'oils-incense' }))
    ];
    totalDocs += oilProducts.totalDocs || 0;

    if (!totalDocs) {
      throw error(404, 'Tag not found');
    }

    // Each collection is paged separately (half a page each), so the last page is
    // whichever collection runs longer, not totalDocs / limit.
    const totalPages = Math.max(wellnessProducts.totalPages || 1, oilProducts.totalPages || 1);

    // Build breadcrumbs
    const breadcrumbs = [
      { name: 'Home', url: `${PUBLIC_SITE_URL}/` },
      { name: 'Health & Beauty', url: `${PUBLIC_SITE_URL}/shop/health-and-beauty` },
      { name: tag.name, url: `${PUBLIC_SITE_URL}/shop/health-and-beauty/tags/${encodeURIComponent(tagName)}` }
    ];

    // Set strong edge caching (6 hours) with long stale window (24 hours)
    setHeaders({
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400',
      'Vary': 'Accept-Encoding',
      'x-key': `tag:${encodeURIComponent(tagName)},health-beauty-by-tag`
    });

    // Build SEO data
    const seoData = buildSEOData({
      title: `${tag.name} Health & Beauty Products`,
      description: `Shop health and beauty products tagged with "${tag.name}". Discover wellness products and essential oils related to ${tag.name}.`,
      canonical: `${PUBLIC_SITE_URL}/shop/health-and-beauty/tags/${encodeURIComponent(tagName)}`,
      breadcrumbs,
      noIndex: page > 1
    });

    return {
      tag,
      products: allProducts,
      pagination: {
        page: page,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
        totalDocs: totalDocs
      },
      currentSort: sort,
      seo: seoData
    };
  } catch (err: unknown) {
    if (is404Error(err)) {
      throw err;
    }
    
    console.error('Error loading health & beauty products by tag:', err);
    
    throw error(500, 'Failed to load tag');
  }
};
