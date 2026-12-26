import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ActorRole, ActorRoleSchema, AuditEventType } from '@/lib/domain/enums';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { assetVersions, comments } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  findAssetByIdOrCode,
  generateShortId,
  jsonError,
  mapCommentRowToDTO,
  parseJsonBody,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const ResolveCommentSchema = z.object({
  resolveCommentId: z.string().trim().min(1),
  isResolved: z.boolean().optional(),
  actorName: z.string().trim().min(1).optional(),
  authorName: z.string().trim().min(1).optional(),
  actorRole: ActorRoleSchema.optional(),
  authorRole: ActorRoleSchema.optional(),
});

const CreateCommentSchema = z.object({
  assetVersionId: z.string().trim().min(1).optional(),
  authorName: z.string().trim().min(1, 'Author name is required.'),
  authorRole: ActorRoleSchema,
  body: z.string().trim().min(1, 'Comment body is required.').max(4000),
  spanStart: z.number().int().nonnegative().nullable().optional(),
  spanEnd: z.number().int().nonnegative().nullable().optional(),
  quotedText: z.string().max(1000).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: rawId } = await context.params;
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const decodedId = decodeURIComponent(rawId);
    const assetRow = await findAssetByIdOrCode(db, workspaceId, decodedId);

    if (!assetRow) {
      return applyCookie(
        jsonError(404, `Asset "${decodedId}" was not found in this workspace.`),
      );
    }

    const parsedBody = await parseJsonBody<Record<string, unknown>>(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const nowIso = new Date().toISOString();

    // Branch A: Toggle resolved state on an existing comment
    if (
      parsedBody.data &&
      typeof parsedBody.data === 'object' &&
      'resolveCommentId' in parsedBody.data &&
      parsedBody.data.resolveCommentId
    ) {
      const resolveVal = ResolveCommentSchema.safeParse(parsedBody.data);
      if (!resolveVal.success) {
        return applyCookie(
          jsonError(
            400,
            'Invalid comment resolution payload.',
            resolveVal.error.flatten(),
          ),
        );
      }

      const {
        resolveCommentId,
        isResolved: explicitResolved,
        actorName,
        authorName,
        actorRole,
        authorRole,
      } = resolveVal.data;

      const [existingComment] = await db
        .select()
        .from(comments)
        .where(
          and(
            eq(comments.workspaceId, workspaceId),
            eq(comments.assetId, assetRow.id),
            eq(comments.id, resolveCommentId),
          ),
        )
        .limit(1);

      if (!existingComment) {
        return applyCookie(
          jsonError(
            404,
            `Comment "${resolveCommentId}" was not found on asset ${assetRow.assetCode}.`,
          ),
        );
      }

      const nextResolved =
        explicitResolved !== undefined
          ? explicitResolved
          : !existingComment.isResolved;
      const resolverName = actorName ?? authorName ?? 'Maya Patel';
      const resolverRole =
        actorRole ?? authorRole ?? ActorRole.COMPLIANCE_REVIEWER;

      await db.transaction(async (tx) => {
        await tx
          .update(comments)
          .set({
            isResolved: nextResolved,
            resolvedBy: nextResolved ? resolverName : null,
            resolvedAt: nextResolved ? nowIso : null,
          })
          .where(
            and(
              eq(comments.workspaceId, workspaceId),
              eq(comments.id, existingComment.id),
            ),
          );

        await appendAuditEvent(tx, workspaceId, {
          eventType: AuditEventType.COMMENT_RESOLVED,
          actorName: resolverName,
          actorRole: resolverRole,
          entityType: 'comment',
          entityId: existingComment.id,
          assetId: assetRow.id,
          summary: `${nextResolved ? 'Resolved' : 'Reopened'} comment on ${assetRow.assetCode}.`,
          payload: {
            assetCode: assetRow.assetCode,
            commentId: existingComment.id,
            isResolved: nextResolved,
          },
          createdAt: nowIso,
        });
      });

      const updatedComment = {
        ...existingComment,
        isResolved: nextResolved,
        resolvedBy: nextResolved ? resolverName : null,
        resolvedAt: nextResolved ? nowIso : null,
      };

      return applyCookie(
        NextResponse.json(
          { comment: mapCommentRowToDTO(updatedComment) },
          { status: 200 },
        ),
      );
    }

    // Branch B: Create a new span-anchored review comment
    const createVal = CreateCommentSchema.safeParse(parsedBody.data);
    if (!createVal.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid comment submission payload.',
          createVal.error.flatten(),
        ),
      );
    }

    const input = createVal.data;
    const targetVersionId = input.assetVersionId ?? assetRow.currentVersionId;
    if (!targetVersionId) {
      return applyCookie(
        jsonError(400, 'Asset does not have an active version to comment on.'),
      );
    }

    const [verRow] = await db
      .select({ id: assetVersions.id, versionNumber: assetVersions.versionNumber })
      .from(assetVersions)
      .where(
        and(
          eq(assetVersions.workspaceId, workspaceId),
          eq(assetVersions.assetId, assetRow.id),
          eq(assetVersions.id, targetVersionId),
        ),
      )
      .limit(1);

    if (!verRow) {
      return applyCookie(
        jsonError(
          404,
          `Asset version "${targetVersionId}" was not found for ${assetRow.assetCode}.`,
        ),
      );
    }

    const newCommentRow = {
      workspaceId,
      id: generateShortId('CMT'),
      assetId: assetRow.id,
      assetVersionId: targetVersionId,
      authorName: input.authorName,
      authorRole: input.authorRole,
      body: input.body,
      spanStart: input.spanStart ?? null,
      spanEnd: input.spanEnd ?? null,
      quotedText: input.quotedText?.trim() || null,
      isResolved: false,
      resolvedBy: null,
      resolvedAt: null,
      createdAt: nowIso,
    };

    await db.transaction(async (tx) => {
      await tx.insert(comments).values(newCommentRow);

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.COMMENT_ADDED,
        actorName: input.authorName,
        actorRole: input.authorRole,
        entityType: 'comment',
        entityId: newCommentRow.id,
        assetId: assetRow.id,
        summary: `${input.authorName} added review comment on ${assetRow.assetCode} v${verRow.versionNumber}.`,
        payload: {
          assetCode: assetRow.assetCode,
          commentId: newCommentRow.id,
          assetVersionId: targetVersionId,
          versionNumber: verRow.versionNumber,
          quotedText: newCommentRow.quotedText,
          spanStart: newCommentRow.spanStart,
          spanEnd: newCommentRow.spanEnd,
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json(
        { comment: mapCommentRowToDTO(newCommentRow) },
        { status: 201 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/assets/[id]/comments] unexpected error:', err);
    return jsonError(
      500,
      'Failed to save review comment.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
