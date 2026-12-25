type Entry = { name: string; is_dir: boolean }
export type Policy = "skip" | "overwrite" | "merge"

export function checkTransfer(
  operation: "move" | "copy",
  sources: Entry[],
  destination: Entry[],
) {
  const types = new Map<string, boolean>()
  const duplicates = new Set<string>()
  for (const item of destination) {
    if (types.has(item.name)) duplicates.add(item.name)
    types.set(item.name, item.is_dir)
  }
  const conflicts = sources.filter((item) => types.has(item.name))
  const incompatible = conflicts.some(
    (item) => duplicates.has(item.name) || types.get(item.name) !== item.is_dir,
  )
  const folders = conflicts.some((item) => item.is_dir)
  const policies: Policy[] = []
  if (conflicts.length) {
    policies.push("skip")
    if (!incompatible) {
      if (operation === "copy" && folders) policies.push("merge")
      policies.push("overwrite")
    }
  }
  return { conflicts, policies, folders, incompatible }
}
