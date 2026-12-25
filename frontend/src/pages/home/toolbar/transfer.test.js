import test from "node:test"
import assert from "node:assert/strict"
import { checkTransfer } from "./transfer.ts"

const file = { name: "video.mp4", is_dir: false }
const folder = { name: "video", is_dir: true }
const items = [file, folder]
for (const op of ["move", "copy"]) {
  test(op + " proceeds without prompting for unrelated names", () => {
    const result = checkTransfer(op, items, [{ ...file, name: "other" }])
    assert.deepEqual(result.conflicts, [])
    assert.deepEqual(result.policies, [])
  })
  test(op + " only prompts about matching files", () => {
    const result = checkTransfer(op, items, [file])
    assert.deepEqual(result.conflicts, [file])
    assert.deepEqual(result.policies, ["skip", "overwrite"])
  })
  test(op + " offers only supported folder policies", () => {
    const result = checkTransfer(op, items, items)
    assert.deepEqual(
      result.policies,
      op === "copy" ? ["skip", "merge", "overwrite"] : ["skip", "overwrite"],
    )
  })
  test(op + " prevents ambiguous overwrites", () => {
    for (const dst of [
      [file, file],
      [{ ...folder, is_dir: false }],
      [folder, { ...file, is_dir: true }],
    ]) {
      assert.deepEqual(checkTransfer(op, items, dst).policies, ["skip"])
    }
  })
}
