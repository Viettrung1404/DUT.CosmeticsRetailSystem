import { isDeepStrictEqual } from 'node:util';
export type Target = {
  model: string;
  region: string;
  project: string;
  profile: string;
  destinations: string[];
};
export type Approval = Target & {
  expires: number;
  iam: boolean;
  privacy: boolean;
  pricing: boolean;
  quota: boolean;
  any: boolean;
  converse: boolean;
  tools: boolean;
  account: boolean;
};
export type Access = {
  mode?: string;
  lab?: boolean;
  smoke?: boolean;
  target: Target;
  approval?: Approval;
};
// Only server composition calls this factory. It never grants a business permission.
export function admission<T>(options: Access, now: number, create: () => T): T | undefined {
  const { mode, lab, smoke, target, approval: a } = options;
  if (mode === 'fake')
    return lab === true && process.env.NODE_ENV === 'test' && !smoke ? create() : undefined;
  if (
    mode !== 'live' ||
    smoke !== true ||
    lab ||
    !a ||
    !Number.isSafeInteger(a.expires) ||
    !(now < a.expires)
  )
    return;
  if (
    ![a.iam, a.privacy, a.pricing, a.quota, a.any, a.converse, a.tools, a.account].every(
      (x) => x === true,
    )
  )
    return;
  if (
    !target.model.trim() ||
    !target.project.trim() ||
    !target.region.trim() ||
    !target.destinations.length ||
    target.destinations.some((d) => !d.trim())
  )
    return;
  if (!target.profile && !isDeepStrictEqual(target.destinations, [target.region])) return;
  const { model, project, region, profile, destinations } = a;
  if (isDeepStrictEqual({ model, project, region, profile, destinations }, target)) return create();
}
