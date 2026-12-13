import { Request, Response } from "express";
import { prisma } from "../prisma/client";

export const listAssignmentCategories = async (
  _req: Request,
  res: Response
) => {
  try {
    const categories = await prisma.assignmentCategory.findMany({
      orderBy: { id: "asc" },
    });

    res.json(categories);
  } catch (err) {
    (void ["Failed to fetch assignment categories:",err], console.error("School operation event: assignmentCategory.controller.ts"));
    res.status(500).json({ message: "Failed to fetch categories" });
  }
};

export const createAssignmentCategory = async (
  req: Request,
  res: Response
) => {
  try {
    const { name } = req.body;

    if (!name) {
      return res.status(400).json({ message: "Name is required" });
    }

    const category = await prisma.assignmentCategory.create({
      data: { name },
    });

    res.status(201).json(category);
  } catch (err) {
    (void ["Failed to create assignment category:",err], console.error("School operation event: assignmentCategory.controller.ts"));
    res.status(500).json({ message: "Failed to create category" });
  }
};

export const updateAssignmentCategory = async (
  req: Request,
  res: Response
) => {
  try {
    const id = Number(req.params.id);
    const { name, weight } = req.body;

    const updated = await prisma.assignmentCategory.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(weight !== undefined && { weight: Number(weight) }),
      },
    });

    res.json(updated);
  } catch (err) {
    (void ["Failed to update category:",err], console.error("School operation event: assignmentCategory.controller.ts"));
    res.status(500).json({ message: "Failed to update category" });
  }
};
