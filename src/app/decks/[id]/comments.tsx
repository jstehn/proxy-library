import type { CommentView } from "@/modules/decks";
import { MAX_COMMENT_LENGTH } from "@/modules/decks";
import { LocalTime } from "@/ui/local-time";
import { deleteCommentAction, postCommentAction } from "../actions";
import { Button } from "@/ui/button";
import { Textarea } from "@/ui/field";
import { EmptyState } from "@/ui/empty-state";
import { ConfirmButton } from "@/ui/confirm-button";

// A deck's comments (design doc 21): oldest first, a box to add one, and a delete button for
// those the viewer may remove (their own, any on their deck, or any at all for an admin).
// `asBox` shows them in a box you open, for the owner's page, where they sit above the builder.

type CommentThread = Readonly<{
  root: CommentView;
  replies: readonly CommentView[];
}>;

/** Groups flat 1-level replies under their parent comment, preserving chronological order. */
function groupCommentThreads(comments: readonly CommentView[]): CommentThread[] {
  const byId = new Set(comments.map((comment) => comment.id));
  const repliesByParent = new Map<number, CommentView[]>();
  const roots: CommentView[] = [];
  for (const comment of comments) {
    if (comment.parentCommentId !== null && byId.has(comment.parentCommentId)) {
      const existing = repliesByParent.get(comment.parentCommentId) ?? [];
      existing.push(comment);
      repliesByParent.set(comment.parentCommentId, existing);
    } else {
      roots.push(comment);
    }
  }
  return roots.map((root) => ({ root, replies: repliesByParent.get(root.id) ?? [] }));
}

function CommentItem(props: {
  deckId: number;
  comment: CommentView;
  canDelete: boolean;
  isReply?: boolean;
}) {
  const { deckId, comment, canDelete, isReply = false } = props;
  return (
    <div
      id={`comment-${comment.id}`}
      className="bg-surface flex scroll-mt-20 flex-col gap-1 rounded-md p-3 text-sm"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <strong>{comment.authorName}</strong>
        {isReply && comment.replyToAuthorName !== null && (
          <span className="text-muted text-xs">replied to {comment.replyToAuthorName}</span>
        )}
        <span className="text-muted text-xs">
          <LocalTime iso={comment.at} withTime />
        </span>
        <span className="flex-1" />
        {comment.body !== null && canDelete && (
          <form action={deleteCommentAction}>
            <input type="hidden" name="deckId" value={deckId} />
            <input type="hidden" name="commentId" value={comment.id} />
            <ConfirmButton
              variant="quiet"
              size="mini"
              aria-label={`Delete ${comment.authorName}'s comment`}
              question="Delete this comment?"
              confirmLabel="Delete"
            >
              Delete
            </ConfirmButton>
          </form>
        )}
      </div>
      {comment.body === null ? (
        <p className="text-muted italic">Comment removed.</p>
      ) : (
        <>
          <p className="break-words whitespace-pre-wrap">{comment.body}</p>
          <details className="mt-1">
            <summary className="text-muted hover:text-foreground inline-block cursor-pointer text-xs select-none">
              Reply
            </summary>
            <form action={postCommentAction} className="mt-2 flex flex-col gap-2">
              <input type="hidden" name="deckId" value={deckId} />
              <input type="hidden" name="parentCommentId" value={comment.id} />
              <Textarea
                name="body"
                rows={2}
                required
                maxLength={MAX_COMMENT_LENGTH}
                aria-label={`Reply to ${comment.authorName}`}
                placeholder={`Reply to ${comment.authorName}…`}
              />
              <Button type="submit" size="mini" className="self-start">
                Post reply
              </Button>
            </form>
          </details>
        </>
      )}
    </div>
  );
}

export function DeckComments(props: {
  deckId: number;
  comments: readonly CommentView[];
  viewerId: string;
  viewerIsAdmin: boolean;
  isOwner: boolean;
  isShared: boolean;
  asBox?: boolean;
}) {
  const canDelete = (comment: CommentView) =>
    props.viewerIsAdmin || props.isOwner || comment.authorId === props.viewerId;
  const threads = groupCommentThreads(props.comments);
  const shownCount = props.comments.filter((comment) => comment.body !== null).length;
  const title = `Comments (${shownCount})`;
  const contents = (
    <>
      {props.isOwner && !props.isShared && (
        <p className="text-muted text-sm">
          This deck is private: only you can read these. Share it to let the playgroup comment.
        </p>
      )}
      {threads.length === 0 ? (
        <EmptyState>No comments yet.</EmptyState>
      ) : (
        <ol className="flex flex-col gap-3">
          {threads.map(({ root, replies }) => (
            <li key={root.id} className="flex flex-col gap-2">
              <CommentItem deckId={props.deckId} comment={root} canDelete={canDelete(root)} />
              {replies.length > 0 && (
                <ol className="border-border-subtle ml-6 flex flex-col gap-2 border-l-2 pl-3">
                  {replies.map((reply) => (
                    <li key={reply.id}>
                      <CommentItem
                        deckId={props.deckId}
                        comment={reply}
                        canDelete={canDelete(reply)}
                        isReply
                      />
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ol>
      )}
      <form action={postCommentAction} className="flex flex-col gap-2">
        <input type="hidden" name="deckId" value={props.deckId} />
        <Textarea
          name="body"
          rows={3}
          required
          maxLength={MAX_COMMENT_LENGTH}
          aria-label="Your comment"
          placeholder={props.isOwner ? "A note about this deck" : "What do you think of this deck?"}
        />
        <Button type="submit" className="self-start">
          Post comment
        </Button>
      </form>
    </>
  );
  if (props.asBox) {
    // Open when there's something to read. A link to #comments (or to one comment) opens it
    // too: browsers open a closed <details> when the address points inside it.
    return (
      <details
        id="comments"
        open={props.comments.length > 0}
        className="border-border-subtle scroll-mt-20 rounded-md border p-3"
      >
        <summary className="cursor-pointer font-medium">{title}</summary>
        <section aria-label="Comments" className="mt-3 flex flex-col gap-3">
          {contents}
        </section>
      </details>
    );
  }
  return (
    <section
      id="comments"
      aria-label="Comments"
      className="border-border-subtle flex scroll-mt-20 flex-col gap-3 border-t pt-6"
    >
      <h2 className="font-medium">{title}</h2>
      {contents}
    </section>
  );
}
