<script lang="ts">
  import Meta from '$lib/components/Meta.svelte';
  import ProductCard from '$lib/components/Shop/ProductCard.svelte';
  import Pagination from '$lib/components/Pagination.svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';

  let { data } = $props();

  const tag = $derived(data.tag);
  const products = $derived(data.products ?? []);
  const pagination = $derived(data.pagination);
  const currentSort = $derived(data.currentSort ?? '-createdAt');
  const seo = $derived(data.seo);
  // Tags are free text, so encode the name before it becomes a path segment.
  const tagSegment = $derived(encodeURIComponent(tag.name));

  // Matches the fixed page size used by +page.server.ts's loader.
  const PER_PAGE = 24;
  const DEFAULT_SORT = '-createdAt';

  const sortOptions = [
    { value: '-createdAt', label: 'Newest' },
    { value: 'name', label: 'Name A-Z' },
    { value: '-name', label: 'Name Z-A' },
  ];

  /** Current query string with `overrides` applied, as `?…` or `''`. */
  function search(overrides: Record<string, string | number | undefined>): string {
    const params = new URLSearchParams(page.url.searchParams);
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined || value === '') {
        params.delete(key);
      } else {
        params.set(key, String(value));
      }
    }
    const query = params.toString();
    return query ? `?${query}` : '';
  }

  function handleSortChange(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value;
    // Changing the sort resets to page 1; the default sort keeps a clean URL.
    goto(resolve(`/shop/home-goods/tags/${tagSegment}${search({ sort: value === DEFAULT_SORT ? undefined : value, p: undefined })}`));
  }

  const rangeStart = $derived(products.length ? (pagination.page - 1) * PER_PAGE + 1 : 0);
  const rangeEnd = $derived(Math.min((pagination.page - 1) * PER_PAGE + products.length, pagination.totalDocs));
</script>

<Meta metadata={seo} />

<section class="page-header-modern">
  <div class="container mx-auto px-4">
    <nav aria-label="Breadcrumb" class="flex items-center gap-2 text-sm text-white/80 mb-4">
      <a href={resolve('/')} class="hover:text-white transition-colors">Home</a>
      <span class="text-white/60" aria-hidden="true">›</span>
      <a href={resolve('/shop')} class="hover:text-white transition-colors">Shop</a>
      <span class="text-white/60" aria-hidden="true">›</span>
      <a href={resolve('/shop/home-goods')} class="hover:text-white transition-colors">Home Goods</a>
      <span class="text-white/60" aria-hidden="true">›</span>
      <span class="text-white font-medium" aria-current="page">{tag.name}</span>
    </nav>
    <p class="text-sm uppercase tracking-wide text-white/70 mb-1">Tagged</p>
    <h1 class="text-3xl md:text-4xl font-bold font-display">{tag.name}</h1>
  </div>
</section>

<section class="section bg-background">
  <div class="container mx-auto px-4">
    <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
      <p class="text-muted-foreground">
        Showing {rangeStart}-{rangeEnd} of {pagination.totalDocs} results
      </p>

      <label class="flex items-center gap-2 text-sm text-muted-foreground">
        Sort by
        <select class="filter-select" value={currentSort} onchange={handleSortChange}>
          {#each sortOptions as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
    </div>

    {#if products.length === 0}
      <div class="flex flex-col items-center text-center py-16 px-4">
        <i class="far fa-home text-5xl text-primary/40 mb-4" aria-hidden="true"></i>
        <h2 class="text-xl font-bold text-foreground mb-2">Nothing on this page</h2>
        <p class="text-muted-foreground max-w-md mb-6">
          There are no more products tagged "{tag.name}" here. Go back to the first page or browse the
          full collection.
        </p>
        <div class="flex flex-wrap justify-center gap-3">
          <a href={resolve(`/shop/home-goods/tags/${tagSegment}${search({ p: undefined })}`)} class="btn-secondary">First page</a>
          <a href={resolve('/shop/home-goods')} class="btn-primary">Browse all Home Goods</a>
        </div>
      </div>
    {:else}
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {#each products as product (product.id)}
          <ProductCard {product} productType="oils-incense" basePath="/shop/home-goods" />
        {/each}
      </div>
    {/if}

    <Pagination
      currentPage={pagination.page}
      totalPages={pagination.totalPages}
      buildHref={(p) => resolve(`/shop/home-goods/tags/${tagSegment}${search({ p: p === 1 ? undefined : p })}`)}
    />
  </div>
</section>

<style>
  .filter-select {
    border: 1px solid hsl(var(--border));
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
    background: hsl(var(--background));
    color: hsl(var(--foreground));
  }

  .filter-select:focus {
    outline: none;
    border-color: hsl(var(--primary));
    box-shadow: 0 0 0 2px color-mix(in srgb, hsl(var(--primary)) 30%, transparent);
  }
</style>
