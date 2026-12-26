import { Request, Response } from "express";
import prisma from "../prisma";
import { schoolIsLocked } from "../services/yearEnrollment.service";

const refuse = (message: string, status = 400) => Object.assign(new Error(message), { status });

/** Amounts are kept to the cent. Anything that is not a plain number is refused. */
function money(value: unknown) {
  const amount = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(amount)) throw refuse("Enter the amount as a number.");
  return Math.round(amount * 100) / 100;
}
const shown = (amount: number) => amount.toLocaleString("en-KE", { maximumFractionDigits: 2 });

const assertOpen = async () => {
  if (await schoolIsLocked(prisma)) throw refuse("System locked");
};

/** Holds the fee until the change is saved, so two payments at once cannot both fit in one balance. */
async function lockFee(tx: any, value: unknown) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw refuse("Invalid fee");
  const [fee] = await tx.$queryRaw`SELECT "id", "amount", "paid" FROM "Fee" WHERE "id" = ${id} FOR UPDATE`;
  if (!fee) throw refuse("This fee no longer exists. Reload the page.", 404);
  return fee as { id: number; amount: number; paid: number };
}

const handle = (work: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await work(req, res);
  } catch (error: any) {
    if (!error?.status) console.error("School operation event: fees.controller.ts");
    res.status(error?.status ?? 500).json({ message: error?.status ? error.message : "The fee could not be saved. Try again." });
  }
};

export const getFees = handle(async (_req, res) => {
  const fees = await prisma.fee.findMany({
    include: { student: true },
    orderBy: {
      paid: "asc", // least paid first
    },
  });

  res.json(fees);
});

export const createFee = handle(async (req, res) => {
  await assertOpen();

  const studentId = Number(req.body.studentId);
  if (!Number.isSafeInteger(studentId) || studentId <= 0) throw refuse("Choose a pupil.");
  const amount = money(req.body.amount);
  if (amount <= 0) throw refuse("The fee must be more than 0.");
  const pupil = await prisma.student.findFirst({ where: { id: studentId, isArchived: false }, select: { id: true } });
  if (!pupil) throw refuse("Pupil not found", 404);

  res.json(await prisma.fee.create({ data: { studentId, amount, paid: 0 } }));
});

export const payFee = handle(async (req, res) => {
  await assertOpen();

  const amount = money(req.body.amount);
  if (amount <= 0) throw refuse("The payment must be more than 0.");

  res.json(await prisma.$transaction(async (tx) => {
    const fee = await lockFee(tx, req.params.id);
    const balance = money(fee.amount - fee.paid);
    if (balance <= 0) throw refuse("This fee is already fully paid.");
    if (amount > balance) throw refuse(`The payment is more than the balance. Only ${shown(balance)} is left to pay.`);
    return tx.fee.update({ where: { id: fee.id }, data: { paid: money(fee.paid + amount) } });
  }));
});

export const updateFee = handle(async (req, res) => {
  await assertOpen();

  const amount = money(req.body.amount);
  if (amount < 0) throw refuse("The fee cannot be below 0.");

  res.json(await prisma.$transaction(async (tx) => {
    const fee = await lockFee(tx, req.params.id);
    if (amount < money(fee.paid)) throw refuse(`${shown(fee.paid)} has already been paid, so the fee cannot be less than that.`);
    return tx.fee.update({ where: { id: fee.id }, data: { amount } });
  }));
});

// 🔥 DELETE FEE
export const deleteFee = handle(async (req, res) => {
  await assertOpen();

  await prisma.$transaction(async (tx) => {
    const fee = await lockFee(tx, req.params.id);
    await tx.fee.delete({ where: { id: fee.id } });
  });
  res.json({ message: "Deleted" });
});
