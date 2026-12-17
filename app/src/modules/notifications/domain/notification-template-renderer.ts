import type { NotificationTemplateDefinition } from './notification-types';

export const DEFAULT_NOTIFICATION_TEMPLATES: readonly NotificationTemplateDefinition[] =
  [
    {
      code: 'PAYMENT_COMPLETED_SMS',
      channel: 'SMS',
      bodyTemplate:
        'PayLink: Payment {{reference}} of {{amount}} EGP completed successfully.',
    },
    {
      code: 'PAYMENT_COMPLETED_PUSH',
      channel: 'PUSH',
      bodyTemplate:
        'Payment {{reference}} ({{amount}} EGP) is completed.',
    },
    {
      code: 'PAYMENT_FAILED_SMS',
      channel: 'SMS',
      bodyTemplate:
        'PayLink: Payment {{reference}} of {{amount}} EGP failed ({{reason}}). Held funds refunded.',
    },
    {
      code: 'PAYMENT_FAILED_PUSH',
      channel: 'PUSH',
      bodyTemplate:
        'Payment {{reference}} ({{amount}} EGP) failed: {{reason}}. Hold released.',
    },
  ];

export interface TemplateVariables {
  reference: string;
  amount: string;
  reason?: string;
}

// Pure template renderer: substitutes {{reference}}, {{amount}}, and {{reason}}.
export function renderNotificationTemplate(
  bodyTemplate: string,
  vars: TemplateVariables,
): string {
  return bodyTemplate
    .replaceAll('{{reference}}', vars.reference)
    .replaceAll('{{amount}}', vars.amount)
    .replaceAll('{{reason}}', vars.reason ?? '');
}
