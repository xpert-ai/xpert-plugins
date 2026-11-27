import { approvalRuleSchema, type ApprovalProjectRole } from "@xpert-ai/contracts";
import { z } from "zod/v3";

export const managementRoles = ["owner", "manager"] satisfies ApprovalProjectRole[];
export const marginApprovalsSchema = z.object({
  approve: approvalRuleSchema,
  accept: approvalRuleSchema,
}).strict();
export const defaultMarginApprovals = {
  approve: { projectRoles: managementRoles },
  accept: { projectRoles: managementRoles },
};
