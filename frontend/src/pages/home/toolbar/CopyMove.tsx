import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
} from "@hope-ui/solid"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { ModalFolderChoose, FolderTreeHandler } from "~/components"
import { usePath, useRouter, useT } from "~/hooks"
import { password, selectedObjs, userCan } from "~/store"
import {
  bus,
  fsCopy,
  fsMove,
  fsList,
  handleResp,
  notify,
  pathJoin,
} from "~/utils"
import { checkTransfer, type Policy } from "./transfer"
import { CgFolderAdd } from "solid-icons/cg"

export const CreateFolderButton = (props: { handler?: FolderTreeHandler }) => {
  if (!userCan("write_content")) {
    return null
  }
  const t = useT()
  return (
    <Button
      leftIcon={<CgFolderAdd />}
      size="sm"
      onClick={() => props.handler?.startCreateFolder()}
    >
      {t("home.toolbar.mkdir")}
    </Button>
  )
}

type Transfer = {
  operation: "copy" | "move"
  src: string
  names: string[]
  dst: string
}

export const CopyMove = () => {
  const t = useT()
  const { pathname } = useRouter()
  const { refresh } = usePath()
  const [selection, setSelection] = createSignal<{
    operation: Transfer["operation"]
    src: string
    items: { name: string; is_dir: boolean }[]
  }>()
  const [pending, setPending] = createSignal<
    Transfer & ReturnType<typeof checkTransfer>
  >()
  const [busy, setBusy] = createSignal(false)
  const handler = (operation: string) => {
    if (operation !== "copy" && operation !== "move") return
    if (busy() || selection()) return
    const items = selectedObjs().map(({ name, is_dir }) => ({ name, is_dir }))
    if (items.length) setSelection({ operation, src: pathname(), items })
  }
  bus.on("tool", handler)
  onCleanup(() => bus.off("tool", handler))

  function close() {
    setPending(undefined)
    setSelection(undefined)
  }

  async function submit(req: Transfer, policy?: Policy) {
    const { src, dst, names, operation } = req
    const overwrite = policy === "overwrite"
    const skip = policy === "skip"
    const resp =
      operation === "copy"
        ? await fsCopy(src, dst, names, overwrite, skip, policy === "merge")
        : await fsMove(src, dst, names, overwrite, skip)
    if (resp.code !== 200) {
      setPending(undefined)
      handleResp(resp)
      return
    }
    close()
    const tasks = resp.data?.tasks ?? []
    const ids = tasks.map((task) => task.id).filter(Boolean)
    if (ids.length) {
      const batchIds = Array.from(
        new Set(
          tasks
            .map((task) => task.batch_id)
            .filter((id): id is string => Boolean(id)),
        ),
      )
      bus.emit("track_tasks", { type: operation, ids, batchIds })
      notify.success(t("home.conflict_policy.queued"))
    } else {
      bus.emit("tool", "tasks_refresh")
      await refresh(false, true)
    }
  }

  async function run(action: () => Promise<void>) {
    if (busy()) return
    setBusy(true)
    try {
      await action()
    } catch (error) {
      notify.error(String(error))
    } finally {
      setBusy(false)
    }
  }

  async function check(dst: string) {
    const current = selection()
    if (!current) return
    const { operation, src, items } = current
    if (
      pathJoin(src, "") === pathJoin(dst, "") ||
      items.some(
        (item) =>
          item.is_dir &&
          pathJoin(dst, "").startsWith(pathJoin(src, item.name, "")),
      )
    ) {
      notify.warning(t("home.conflict_policy.invalid_target"))
      return
    }
    const resp = await fsList(dst, password(), 1, 0, true)
    if (resp.code !== 200) {
      handleResp(resp)
      return
    }
    const result = checkTransfer(operation, items, resp.data.content ?? [])
    const req = { operation, src, dst, names: items.map((item) => item.name) }
    if (result.conflicts.length) {
      setPending({ ...req, ...result })
    } else {
      await submit(req)
    }
  }

  async function choose(policy: Policy) {
    const req = pending()
    if (!req || !req.policies.includes(policy)) return
    if (policy === "skip" && req.conflicts.length === req.names.length) {
      close()
      notify.info(t("home.conflict_policy.skipped"))
      return
    }
    await submit(req, policy)
  }

  return (
    <>
      <ModalFolderChoose
        header={t("home.toolbar.choose_dst_folder")}
        opened={!!selection() && !pending()}
        onClose={close}
        loading={busy()}
        headerSlot={(handler) => <CreateFolderButton handler={handler} />}
        onSubmit={(dst) => run(() => check(dst))}
      />
      <Modal
        opened={!!pending()}
        onClose={() => {
          if (!busy()) close()
        }}
        closeOnOverlayClick={!busy()}
        closeOnEsc={!busy()}
        size="md"
      >
        <ModalOverlay />
        <ModalContent>
          <Show when={pending()}>
            {(req) => (
              <>
                <ModalHeader>
                  {t("home.upload.conflict_title", {
                    count: req().conflicts.length,
                  })}
                </ModalHeader>
                <ModalBody>
                  <Text css={{ overflowWrap: "anywhere" }}>
                    {t("home.conflict_policy.target", { path: req().dst })}
                  </Text>
                  <VStack
                    alignItems="start"
                    my="$3"
                    maxH="20vh"
                    overflowY="auto"
                    css={{ overflowWrap: "anywhere" }}
                  >
                    <For each={req().conflicts.slice(0, 50)}>
                      {(item) => (
                        <Text>
                          {item.name}
                          {item.is_dir ? "/" : ""}
                        </Text>
                      )}
                    </For>
                    <Show when={req().conflicts.length > 50}>
                      <Text>
                        {t("home.upload.conflict_more", {
                          count: req().conflicts.length - 50,
                        })}
                      </Text>
                    </Show>
                  </VStack>
                  <Show when={req().incompatible}>
                    <Text>{t("home.conflict_policy.incompatible")}</Text>
                  </Show>
                  <VStack mt="$3" spacing="$2">
                    <For each={req().policies}>
                      {(policy) => (
                        <Button
                          w="$full"
                          disabled={busy()}
                          colorScheme={
                            policy === "overwrite" ? "danger" : "neutral"
                          }
                          onClick={() => run(() => choose(policy))}
                        >
                          {policy === "merge"
                            ? t("home.conflict_policy.merge")
                            : policy === "skip"
                              ? t("home.conflict_policy.skip_items")
                              : req().folders
                                ? t("home.upload.conflict_folder_overwrite")
                                : t("home.conflict_policy.overwrite_existing")}
                        </Button>
                      )}
                    </For>
                  </VStack>
                </ModalBody>
                <ModalFooter>
                  <Button disabled={busy()} variant="ghost" onClick={close}>
                    {t("global.cancel")}
                  </Button>
                </ModalFooter>
              </>
            )}
          </Show>
        </ModalContent>
      </Modal>
    </>
  )
}
