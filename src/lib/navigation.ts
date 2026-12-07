function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

export function isActivePath(pathname: string, href: string): boolean {
  return withoutTrailingSlash(pathname) === withoutTrailingSlash(href);
}
