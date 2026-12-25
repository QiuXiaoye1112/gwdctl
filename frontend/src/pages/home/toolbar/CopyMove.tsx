import {
  Button,
  HStack,
  ModalCloseButton,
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
import { getMainColor, password, selectedObjs, userCan } from "~/store"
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
  const [policy, setPolicy] = createSignal<Policy>("skip")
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
      setPolicy("skip")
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
        centered
        motionPreset="scale"
        blockScrollOnMount={false}
        size={{ "@initial": "xs", "@md": "md" }}
      >
        <ModalOverlay />
        <ModalContent
          css={{ maxHeight: "90dvh", width: "calc(100vw - 24px)", my: "5dvh" }}
        >
          <ModalCloseButton disabled={busy()} />
          <Show when={pending()}>
            {(req) => (
              <>
                <ModalHeader pr="$12">
                  {t("home.upload.conflict_title", {
                    count: req().conflicts.length,
                  })}
                </ModalHeader>
                <ModalBody css={{ overflowY: "auto", minHeight: 0 }}>
                  <VStack w="$full" alignItems="stretch" spacing="$3">
                    <Text
                      fontSize="$sm"
                      color="$neutral11"
                      css={{ overflowWrap: "anywhere" }}
                    >
                      {t("home.conflict_policy.target", { path: req().dst })}
                    </Text>
                    <VStack
                      w="$full"
                      alignItems="start"
                      spacing="$1"
                      p="$2_5"
                      rounded="$md"
                      border="1px solid $neutral6"
                      bg="$neutral2"
                      css={{
                        maxHeight: "min(180px, 20dvh)",
                        overflowY: "auto",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <For each={req().conflicts.slice(0, 50)}>
                        {(item) => (
                          <Text fontSize="$xs" color="$neutral12">
                            {item.name}
                            {item.is_dir ? "/" : ""}
                          </Text>
                        )}
                      </For>
                      <Show when={req().conflicts.length > 50}>
                        <Text fontSize="$xs" color="$neutral10">
                          {t("home.upload.conflict_more", {
                            count: req().conflicts.length - 50,
                          })}
                        </Text>
                      </Show>
                    </VStack>
                    <Show when={req().incompatible}>
                      <Text fontSize="$sm" color="$neutral11">
                        {t("home.conflict_policy.incompatible")}
                      </Text>
                    </Show>
                    <VStack
                      w="$full"
                      spacing="$2"
                      role="radiogroup"
                      aria-label={t("home.conflict_policy.action")}
                    >
                      <For each={req().policies}>
                        {(option) => {
                          const selected = () => policy() === option
                          const label = () =>
                            option === "merge"
                              ? t("home.conflict_policy.merge")
                              : option === "skip"
                                ? t("home.conflict_policy.skip_items")
                                : req().folders
                                  ? t("home.upload.conflict_folder_overwrite")
                                  : t("home.conflict_policy.overwrite_existing")
                          return (
                            <HStack
                              as="label"
                              w="$full"
                              p="$3"
                              rounded="$md"
                              spacing="$3"
                              alignItems="start"
                              cursor={busy() ? "default" : "pointer"}
                              border={
                                selected()
                                  ? `1px solid ${getMainColor()}`
                                  : "1px solid $neutral6"
                              }
                              bg={selected() ? "$info2" : "transparent"}
                            >
                              <input
                                type="radio"
                                name="transfer-policy"
                                value={option}
                                style={{
                                  "accent-color": getMainColor(),
                                  width: "16px",
                                  height: "16px",
                                  margin: "3px 0 0",
                                  "flex-shrink": 0,
                                  cursor: "inherit",
                                }}
                                checked={selected()}
                                disabled={busy()}
                                onChange={() => setPolicy(option)}
                              />
                              <VStack alignItems="start" spacing="$0_5">
                                <Text fontSize="$sm" fontWeight="$medium">
                                  {label()}
                                </Text>
                                <Text fontSize="$xs" color="$neutral11">
                                  {t(
                                    "home.conflict_policy." + option + "_desc",
                                  )}
                                </Text>
                              </VStack>
                            </HStack>
                          )
                        }}
                      </For>
                    </VStack>
                  </VStack>
                </ModalBody>
                <ModalFooter display="flex" gap="$2">
                  <Button
                    disabled={busy()}
                    colorScheme="neutral"
                    onClick={close}
                  >
                    {t("global.cancel")}
                  </Button>
                  <Button
                    loading={busy()}
                    colorScheme={policy() === "overwrite" ? "danger" : "accent"}
                    onClick={() => run(() => choose(policy()))}
                  >
                    {policy() === "overwrite"
                      ? t("home.conflict_policy.confirm_overwrite")
                      : policy() === "skip" &&
                          req().conflicts.length === req().names.length
                        ? t("home.conflict_policy.confirm_skip")
                        : req().operation === "move"
                          ? t("home.conflict_policy.confirm_move")
                          : t("home.conflict_policy.confirm_copy")}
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
