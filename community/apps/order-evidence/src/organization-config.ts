import { ConflictException } from "@nestjs/common";
import { z } from "zod/v3";
import type { ProjectHumanAccess } from "@xpert-ai/plugin-sdk";
import { approvalRuleSchema } from "@xpert-ai/contracts";
import { PROJECT_TYPE, STEPS } from "./definition.js";
import { configSchema, type Config } from "./model.js";

const orderProject = z.object({
  applicationKey: z.literal(PROJECT_TYPE.applicationKey),
  projectTypeKey: z.literal(PROJECT_TYPE.projectTypeKey),
});
const scopedAccess = orderProject.extend({
  applicationBindings: z.object({
    coordinatorId: z.string().uuid(),
    roles: configSchema.shape.assistants.unwrap().strip(),
    settings: z.object({
      members: z.record(z.array(z.string().uuid())),
      approvals: z.record(approvalRuleSchema).optional(),
    }),
  }),
});
export function organizationConfig(access: ProjectHumanAccess) {
  const parsed = scopedAccess.safeParse(access);
  if (!parsed.success)
    throw new ConflictException("organization_application_setup_required");
  const { coordinatorId, roles, settings } = parsed.data.applicationBindings;
  if (!settings.approvals) {
    const legacy = configSchema.shape.approvers
      .unwrap()
      .strip()
      .safeParse(settings.members);
    if (!legacy.success)
      throw new ConflictException("organization_application_setup_required");
    return {
      coordinatorId,
      config: { assistants: roles, approvers: legacy.data },
    };
  }
  if (STEPS.some((step) => !settings.approvals?.[step.key]))
    throw new ConflictException("organization_application_setup_required");
  return {
    coordinatorId,
    config: { assistants: roles, approvalRules: settings.approvals },
  };
}

export function orderApprovalRules(config: Config) {
  return (
    config.approvalRules ??
    Object.fromEntries(
      Object.entries(config.approvers ?? {}).map(([key, userIds]) => [
        key,
        { userIds },
      ]),
    )
  );
}

const maintenanceRole = orderProject.extend({
  applicationBindings: z.object({ roles: z.object({ capability: z.string().uuid() }) }),
});
const methodPublication = orderProject.extend({
  applicationBindings: z.object({
    settings: z.object({ members: z.object({ capabilityPublishers: z.array(z.string().uuid()) }) }),
  }),
});

export function maintenanceAssistantId(access: ProjectHumanAccess) {
  const binding = maintenanceRole.safeParse(access);
  return binding.success ? binding.data.applicationBindings.roles.capability : undefined;
}

export function canPublishMethod(access: ProjectHumanAccess, userId: string) {
  const binding = methodPublication.safeParse(access);
  return binding.success && binding.data.applicationBindings.settings.members.capabilityPublishers.includes(userId);
}
