/**
 * What must not depend on which test file comes first.
 *
 * A test that borrows another clock zone puts the old one back. Without a name to put back, the zone
 * of the machine would stay, while formatters made before that keep the one `bun test` starts in.
 */
process.env.TZ ??= 'UTC';

// It picks how it sends as it loads. A file with a DOM would pick for files that have none.
await import('axios');
