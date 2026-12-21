import { PrismaClient } from '@prisma/client';
import { asFinishedYearError } from '../services/finishedYear.service';

export const prisma = new PrismaClient().$extends({
  query: { async $allOperations({ args, query }) { try { return await query(args); } catch (error) { throw asFinishedYearError(error); } } },
}) as unknown as PrismaClient;
