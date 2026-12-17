/** Mirrors `isMagnitudePortable` without depending on daemon-management. */
export const isPortableRuntime = (
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean => {
  const home = environment.MAGNITUDE_HOME?.trim()
  return Boolean(home)
    || environment.MAGNITUDE_PORTABLE === "1"
    || environment.MAGNITUDE_PORTABLE === "true"
}
