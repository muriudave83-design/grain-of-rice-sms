import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";

/**
 * The database refuses every change to a finished year (migration 20261221000000). This turns that refusal into
 * one clear answer on every screen, including the older ones that hide the reason behind a general message.
 */
const current = new AsyncLocalStorage<{ year?: string }>();
export const finishedYearMessage = (year: string) => `${year} is finished. Its records can be viewed but not changed or deleted.`;

export function asFinishedYearError(error: any) {
  const year = /FINISHED_YEAR (\d{4}\S*)/.exec(String(error?.message ?? ""))?.[1]?.replace(/\W+$/, "");
  if (!year) return error;
  const request = current.getStore();
  if (request) request.year = year;
  return Object.assign(new Error(finishedYearMessage(year)), { status: 409 });
}

export function explainFinishedYear(_req: Request, res: Response, next: NextFunction) {
  const request: { year?: string } = {};
  const json = res.json.bind(res);
  res.json = (body?: any) => {
    if (!request.year || res.statusCode < 400) return json(body);
    const message = finishedYearMessage(request.year);
    return res.status(409) && json({ message, error: message });
  };
  current.run(request, next);
}
