/**
 * A page's words have to match what the page is showing.
 *
 * The pools spread carried "Pools & Fitness Studio" and "Swimming Pools & Gym Render"
 * as fixed labels. When the developer's only image is a pool and nothing on the
 * spread mentions fitness, the page was describing a gym it did not have.
 */

export type PoolsWording = { title: string; subtitle: string; label: string; heading: string };

export function poolsWording(input: {
  hasGymContent: boolean;
  hasPoolImage: boolean;
}): PoolsWording {
  const { hasGymContent, hasPoolImage } = input;
  if (hasGymContent) {
    return {
      title: "Pools & Fitness Studio",
      subtitle: "Year-round swimming pools, wellness & training facilities",
      label: hasPoolImage ? "Swimming Pools & Gym Render" : "Pools & Fitness Render",
      heading: "AQUATICS & FITNESS",
    };
  }
  return {
    title: "Pools",
    subtitle: "Swimming pools for residents",
    label: "Swimming Pools Render",
    heading: "POOLS",
  };
}

/**
 * The developer's own condition on every render they publish: their brochure states
 * that visual materials are illustrative and not to scale. It prints on any page
 * carrying one of their renders, as a single line.
 */
export const RENDER_DISCLAIMER = "Visual materials are illustrative and not to scale.";

export function renderDisclaimer(): string {
  return RENDER_DISCLAIMER;
}
