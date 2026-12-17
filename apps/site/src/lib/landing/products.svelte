<script lang="ts">
  const organization = "https://github.com/artisanstreet";
  const products = [
    { name: "SER", href: `${organization}/svelte-effect-runtime` },
    { name: "Aqua", href: `${organization}/aqua` },
    { name: "Artisan Editor", href: `${organization}/editor` },
    { name: "Artisan Passwords", href: "/passwords" },
  ];
</script>

<nav aria-label="Products">
  <ul>
    {#each products as { name, href } (name)}
      <li><a class="product" {href}>{name}</a></li>
    {/each}
  </ul>
</nav>

<style>
  nav {margin-top: auto; padding-top: 1.5rem;}

  ul {
    display: grid;
    justify-items: start;
    margin: 0 0 -0.5625rem;
    padding: 0;
    list-style: none;
  }

  .product {
    display: block;
    padding-block: 0.5625rem;
    text-box: trim-both cap alphabetic;
    color: var(--secondary);
    font-size: 1.5rem;
    font-weight: 500;
    line-height: 1.4;
    text-decoration: none;
  }

  .product:hover {color: var(--link);}

  @supports (background-clip: text) {
    @media (forced-colors: none) {
      .product:hover {
        background: var(--sky-link-gradient);
        background-clip: text;
        color: transparent;
      }
    }
  }

  .product:focus-visible {outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px;}

  @media (max-width: 850px) and (min-height: 501px), (max-width: 600px) {
    nav {margin-top: 1rem; padding-top: 0;}
    ul {margin-bottom: 0; display: flex; flex-wrap: wrap; column-gap: 1.125rem;}
    .product {font-size: 0.9375rem;}
  }

  @media (max-height: 500px) {
    nav {margin-top: 8px; padding-top: 0;}
    ul {margin-bottom: 0; display: flex; flex-wrap: wrap; column-gap: 0.875rem;}
    .product {padding-block: 6px; font-size: 0.875rem;}
  }
</style>
