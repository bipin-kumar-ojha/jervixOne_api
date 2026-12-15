import { Employee } from "../models/employee.model.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";

const resources = {
  employees: {
    count: (organizationId) => Employee.countDocuments({ organizationId, status: "active" }),
    label: "employees",
    errorCode: "EMPLOYEE_LIMIT_REACHED",
  },
  users: {
    count: (organizationId) => User.countDocuments({ organizationId, isActive: true, isDeleted: false }),
    label: "users",
    errorCode: "USER_LIMIT_REACHED",
  },
};

export const checkSubscriptionLimit = (resource) => async (req, res, next) => {
  try {
    const definition = resources[resource];
    if (!definition) throw new ApiError(500, "Unsupported subscription limit");

    const limit = req.subscription?.limits?.maxEmployees;
    const current = await definition.count(req.user.organizationId);

    if (Number.isFinite(limit) && current >= limit) {
      throw new ApiError(
        403,
        `Your current subscription allows up to ${limit} ${definition.label}.`,
        true,
        definition.errorCode,
      );
    }

    next();
  } catch (error) {
    next(error);
  }
};
