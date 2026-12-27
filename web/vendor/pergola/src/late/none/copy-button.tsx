/** For an app whose pages have nothing to copy. It says so at once when one comes to need it. */
export function CopyButton(): never {
  throw new Error(
    'pergola: this page has a path or a block of code with a copy button, and the build leaves that out with "pergola-no-copy". Leave out `copy` on Breadcrumbs, and give a CodeBlock `copy={false}`',
  );
}
