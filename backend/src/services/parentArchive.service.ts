import { AuditAction } from "@prisma/client";

/**
 * A parent with a login is archived when that login is archived, whichever page did it.
 * Parent.isArchived is only for parents who have no login.
 */
export const activeParent = { OR: [{ userId: null, isArchived: false }, { user: { isArchived: false } }] };
export const archivedParent = { OR: [{ userId: null, isArchived: true }, { user: { isArchived: true } }] };

const refuse = (message: string, status: number) => Object.assign(new Error(message), { status });

/** `id` is the parent record, or the login number of a parent account that has no parent record. */
async function setArchived(client: any, id: string, archived: boolean, actor: { id: number; role: string }) {
  await client.$transaction(async (tx: any) => {
    const parent = await tx.parent.findUnique({ where: { id }, select: { id: true, userId: true } });
    const account = !parent && /^\d{1,9}$/.test(id) ? await tx.user.findFirst({ where: { id: Number(id), role: "PARENT" }, select: { id: true } }) : null;
    if (!parent && !account) throw refuse("Parent not found", 404);

    const userId = parent ? parent.userId : account.id;
    const changed = userId
      ? await tx.user.updateMany({
          where: { id: userId, isArchived: !archived },
          data: archived ? { isArchived: true, isActive: false, authVersion: { increment: 1 } } : { isArchived: false, isActive: true },
        })
      : await tx.parent.updateMany({ where: { id, isArchived: !archived }, data: { isArchived: archived } });
    if (changed.count !== 1) throw refuse(archived ? "This parent is already archived." : "This parent is not archived.", 409);

    await tx.auditLog.create({
      data: {
        action: AuditAction.USER_UPDATED,
        entityType: parent ? "Parent" : "User",
        entityId: id,
        actorUserId: String(actor.id),
        actorRole: actor.role,
        metadata: { archived },
      },
    });
  });
}

export const archiveParent = (client: any, id: string, actor: { id: number; role: string }) => setArchived(client, id, true, actor);
export const restoreParent = (client: any, id: string, actor: { id: number; role: string }) => setArchived(client, id, false, actor);

/** Every archived parent, including old parent logins that never had a parent record. */
export async function listArchivedParents(client: any) {
  const parents = await client.parent.findMany({ where: archivedParent, select: { id: true, name: true, email: true, phone: true }, orderBy: { name: "asc" } });
  const accounts = await client.user.findMany({ where: { role: "PARENT", isArchived: true, parent: null }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } });
  return [...parents, ...accounts];
}
