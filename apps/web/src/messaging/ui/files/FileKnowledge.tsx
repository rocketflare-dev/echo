import { BookOpenIcon } from '@heroicons/react/24/outline'
import { api, formatBytes, Modal, showToast } from '@rocketflare/kit-sdk/ui-kit'
import type { MessageFile } from '@rocketflare/shared/files/index'
import {
  fileKnowledgeSchema,
  fileKnowledgeUrl,
  KNOWLEDGE_FILE_MAX_BYTES,
  type FileKnowledge as Knowledge,
} from '@rocketflare/shared/files/knowledge'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

const READERS = {
  workspace: 'Everyone in the workspace can find it there, and Echo can use it in its answers.',
  conversation:
    'Only the people in this conversation can find it there, and Echo uses it only for them. That follows who is in the conversation.',
}

/** Adds a document sent in a message to the Knowledge base, or says that it is there. */
export function FileKnowledge({ file }: { file: MessageFile }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-square btn-sm mr-1 shrink-0 pointer-coarse:size-11"
        title="Add to Knowledge base"
        aria-haspopup="dialog"
        aria-label={`Add ${file.name} to Knowledge base`}
        onClick={() => setOpen(true)}
      >
        <BookOpenIcon aria-hidden="true" className="size-4" />
      </button>
      {open && <Dialog file={file} onClose={() => setOpen(false)} />}
    </>
  )
}

function Dialog({ file, onClose }: { file: MessageFile; onClose: () => void }) {
  const client = useQueryClient()
  const queryKey = [MESSAGING_MESSAGES_ENTITY, 'file-knowledge', file.id]
  const url = fileKnowledgeUrl(file.id)
  const tooLarge = file.sizeBytes > KNOWLEDGE_FILE_MAX_BYTES
  const { data, isError } = useQuery({
    queryKey,
    queryFn: () => api.get(url, { schema: fileKnowledgeSchema }),
    enabled: !tooLarge,
    // Somebody else may have added it since this was last open.
    staleTime: 0,
  })
  const done = (words: string) => (now: Knowledge) => {
    client.setQueryData(queryKey, now)
    client.invalidateQueries({ queryKey: ['documents'] })
    showToast(words, 'success')
    onClose()
  }
  const add = useMutation({
    mutationFn: () => api.post(url, {}, { schema: fileKnowledgeSchema }),
    onSuccess: done(`${file.name} is being added to the Knowledge base`),
  })
  const remove = useMutation({
    mutationFn: async () => fileKnowledgeSchema.parse(await api.delete(url)),
    onSuccess: done(`${file.name} was taken out of the Knowledge base`),
  })
  const busy = add.isPending || remove.isPending

  return (
    <Modal
      open
      onClose={onClose}
      title={data?.added ? 'In the Knowledge base' : 'Add to Knowledge base'}
      actions={
        <>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            {data?.added || tooLarge ? 'Close' : 'Cancel'}
          </button>
          {data?.added && data.mayRemove && (
            <button
              type="button"
              className="btn btn-outline btn-error btn-sm"
              disabled={busy}
              onClick={() => remove.mutate()}
            >
              Take out
            </button>
          )}
          {data?.documentId && (
            <Link className="btn btn-primary btn-sm" to={`/documents/${data.documentId}`}>
              Open
            </Link>
          )}
          {data && !data.added && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => add.mutate()}
            >
              {add.isPending ? 'Adding…' : 'Add'}
            </button>
          )}
        </>
      }
    >
      <p className="break-words font-medium">{file.name}</p>
      {tooLarge ? (
        <p className="mt-2 text-sm">
          This file is {formatBytes(file.sizeBytes)}. The Knowledge base takes files up to{' '}
          {formatBytes(KNOWLEDGE_FILE_MAX_BYTES)}.
        </p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-error text-sm">
          This could not be looked up. Close it and try again.
        </p>
      ) : data ? (
        <>
          <p className="mt-2 text-sm">{READERS[data.readers]}</p>
          <p className="mt-2 text-muted text-sm">It goes when this message is deleted.</p>
        </>
      ) : (
        <p role="status" className="mt-2 text-muted text-sm">
          Looking it up…
        </p>
      )}
    </Modal>
  )
}
