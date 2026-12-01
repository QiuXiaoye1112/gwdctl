import { shouldKeepState, ObjStore, objStore, State, selectAll } from "~/store/obj"
import { getGlobalPage, setGlobalPage } from "~/hooks"
import { encodePath, pathDir } from "~/utils"
import { clearSelectionCache } from "~/pages/home/folder/helper"

interface History {
  obj: object
  page: number
  scroll: number
}

export const HistoryMap = new Map<string, History>()

const waitForNextFrame = () => {
  return new Promise((resolve) => setTimeout(resolve))
}

export const getHistoryKey = (path: string, page?: number) => {
  const pathname = encodePath(path)
  return page && page > 1 ? `${pathname}?page=${page}` : pathname
}

export const recordHistory = (path: string, page?: number) => {
  const obj = JSON.parse(JSON.stringify(objStore))
  if (
    ![State.FetchingMore, State.Folder, State.File].includes(objStore.state)
  ) {
    return
  }
  if (objStore.state === State.FetchingMore) {
    obj.state = State.Folder
  }
  if (Array.isArray(obj.objs)) {
    for (const item of obj.objs) {
      item.selected = false
    }
  }
  const key = getHistoryKey(path, page)
  const history = {
    obj,
    page: page ?? getGlobalPage(),
    scroll: window.scrollY,
  }
  HistoryMap.set(key, history)
  console.log(`record history: [${key}]`)
}

export const recoverHistory = async (path: string, page?: number) => {
  const key = getHistoryKey(path, page)
  const history = HistoryMap.get(key)
  if (!history) return
  setGlobalPage(history.page)
  shouldKeepState() || ObjStore.setState(State.Initial)
  await waitForNextFrame()
  if (history.obj && Array.isArray((history.obj as any).objs)) {
    for (const item of (history.obj as any).objs) {
      item.selected = false
    }
  }
  selectAll(false)
  clearSelectionCache()
  ObjStore.set(JSON.parse(JSON.stringify(history.obj)))
  selectAll(false)
  await waitForNextFrame()
  window.scroll({ top: history.scroll })
}

export const hasHistory = (path: string, page?: number) => {
  const key = getHistoryKey(path, page)
  return HistoryMap.has(key)
}

export const clearHistory = (path: string, page?: number) => {
  const key = getHistoryKey(path, page)
  if (hasHistory(path, page)) {
    HistoryMap.delete(key)
    console.log(`clear history: [${key}]`)
  }
}

export const clearUploadedFolderHistory = (dirs: Iterable<string>) => {
  const affected = new Set<string>()
  for (const dir of dirs) {
    let path = dir || "/"
    while (!affected.has(path)) {
      affected.add(path)
      if (path === "/") break
      path = pathDir(path) || "/"
    }
  }
  const keys = new Set(Array.from(affected, (path) => getHistoryKey(path)))
  for (const key of HistoryMap.keys()) {
    if (keys.has(key.split("?page=", 1)[0])) HistoryMap.delete(key)
  }
  return affected
}

document.addEventListener(
  "click",
  (e) => {
    let target = e.target as HTMLElement
    let link = target.closest("a")
    let path = link?.getAttribute("href")
    if (path && path.startsWith("/")) {
      clearHistory(decodeURIComponent(path))
    }
  },
  true,
)
