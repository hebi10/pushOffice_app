import type { InboxApp } from './native';

export function filterApps(apps: InboxApp[], query: string) {
  const term = query.trim().toLowerCase();
  return term ? apps.filter(app => (app.name + ' ' + app.packageName).toLowerCase().includes(term)) : apps;
}

export function updatePackages(selected: string[], targets: string[], add: boolean) {
  const result = new Set(selected);
  for (const pkg of targets) {
    if (add) result.add(pkg);
    else result.delete(pkg);
  }
  return [...result];
}
