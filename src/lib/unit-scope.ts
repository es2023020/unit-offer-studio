/**
 * Which units a screen is showing.
 *
 * The Units page could only ever show one project, so there was no place in the
 * product where a person could see their own portfolio: 42 projects imported and
 * no company-wide total anywhere. "All projects" is the view a developer opens
 * first, so the scope is a named thing with a sentinel rather than "no project
 * selected", which every other screen would read as a missing selection.
 */
export const ALL_PROJECTS = "all";

export type ScopedUnit = { project_id: string };

export function unitsInScope<T extends ScopedUnit>(units: T[], projectId: string): T[] {
  if (projectId === ALL_PROJECTS) return units;
  return units.filter((unit) => unit.project_id === projectId);
}

export function isAllProjects(projectId: string): boolean {
  return projectId === ALL_PROJECTS;
}
