import apiClient from "../services/apiClient";

export const createAssignment = async (classId: number, data: any) => {
  try {
    const res = await apiClient.post(
      `/teacher/class/${classId}/assignment`,
      data
    );

    return res.data;
  } catch (err) {
    (void ["Create assignment failed:",err], console.error("School operation event: assignmentApi.ts"));
    throw err;
  }
};
