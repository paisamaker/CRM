export const ROLES = ['ceo', 'manager', 'finance', 'employee'] as const;
export type Role = (typeof ROLES)[number];

export type Action =
  | 'create'
  | 'read'
  | 'update'
  | 'delete'
  | 'approve'
  | 'export'
  | 'manage'
  | 'submit';

export type Resource =
  | 'dashboard_ceo'
  | 'dashboard_employee'
  | 'users'
  | 'settings'
  | 'audit'
  | 'clients'
  | 'leads'
  | 'projects'
  | 'tasks'
  | 'tasks_monitoring'
  | 'time_logs'
  | 'transactions'
  | 'invoices'
  | 'vendors'
  | 'contracts'
  | 'bank_accounts'
  | 'payroll'
  | 'finance_overview'
  | 'approvals'
  | 'alerts'
  | 'analytics'
  | 'notifications'
  | 'files'
  | 'chat'
  | 'budgets'
  | 'attendance'
  | 'teams'
  | 'meetings'
  | 'leaves'
  | 'forex_requests';

type PermissionMap = Record<Role, Partial<Record<Resource, Action[]>>>;

const ALL: Action[] = ['create', 'read', 'update', 'delete', 'approve', 'export', 'manage', 'submit'];
const CRUD: Action[] = ['create', 'read', 'update', 'delete'];
const READ: Action[] = ['read'];
const CRU: Action[] = ['create', 'read', 'update'];

export const PERMISSIONS: PermissionMap = {
  ceo: {
    dashboard_ceo: READ,
    dashboard_employee: READ,
    users: ALL,
    settings: ALL,
    audit: READ,
    clients: CRUD,
    leads: CRUD,
    projects: CRUD,
    tasks: CRUD,
    tasks_monitoring: READ,
    time_logs: CRUD,
    transactions: [...CRUD, 'export', 'submit'],
    invoices: [...CRUD, 'export', 'submit'],
    vendors: CRUD,
    contracts: CRUD,
    bank_accounts: CRUD,
    payroll: [...CRUD, 'approve', 'manage'],
    finance_overview: ['read', 'export'],
    approvals: ['read', 'approve', 'create'],
    alerts: ['read', 'update', 'manage'],
    analytics: ['read', 'export'],
    notifications: ['read', 'update'],
    files: CRUD,
    chat: CRUD,
    budgets: [...CRUD, 'approve'],
    attendance: [...CRUD, 'manage'],
    teams: ALL,
    meetings: CRUD,
    leaves: ['read', 'approve', 'manage'],
    forex_requests: ALL,
  },
  /**
   * Manager ≈ employee + bill/invoice drafting.
   * Extra vs employee: create invoices and submit bill approvals to CEO.
   * No user admin, payroll, analytics, or CEO dashboard.
   */
  manager: {
    dashboard_employee: READ,
    /** Personal profile settings page (company prefs remain CEO-only in UI/API) */
    settings: READ,
    clients: READ,
    leads: READ,
    /** update allows rename, merge, and team assign on projects */
    projects: ['read', 'update'],
    tasks: ['create', 'read', 'update', 'delete'],
    time_logs: CRUD,
    /** update/delete allowed only for own draft/pending/rejected expense bills (enforced in routes) */
    transactions: ['create', 'read', 'update', 'delete', 'submit'],
    invoices: ['create', 'read', 'update', 'delete', 'submit'],
    finance_overview: READ,
    approvals: ['create', 'read'],
    alerts: ['read', 'update'],
    notifications: ['read', 'update'],
    files: ['create', 'read'],
    chat: CRUD,
    attendance: ['create', 'read', 'update'],
    teams: CRUD,
    meetings: CRUD,
    leaves: ['create', 'read'],
    forex_requests: ['create', 'read', 'update', 'delete', 'approve'],
  },
  finance: {
    dashboard_employee: READ,
    settings: READ,
    clients: READ,
    leads: READ,
    projects: READ,
    tasks: READ,
    time_logs: CRUD,
    transactions: [...CRUD, 'export', 'submit'],
    invoices: [...CRUD, 'export', 'submit'],
    vendors: CRUD,
    contracts: CRUD,
    bank_accounts: CRUD,
    payroll: [...CRUD, 'submit', 'manage'],
    finance_overview: ['read', 'export'],
    approvals: ['create', 'read'],
    alerts: ['read', 'update'],
    analytics: ['read', 'export'],
    notifications: ['read', 'update'],
    files: ['create', 'read'],
    chat: CRUD,
    budgets: CRU,
    attendance: ['create', 'read', 'update'],
    teams: READ,
    meetings: CRUD,
    leaves: ['create', 'read'],
    /** FOREX designation staff only — assignment enforced in routes */
    forex_requests: ['read', 'update', 'approve', 'submit'],
  },
  employee: {
    dashboard_employee: READ,
    settings: READ,
    clients: READ,
    leads: READ,
    projects: READ,
    tasks: ['create', 'read', 'update', 'delete'],
    time_logs: CRUD,
    /** update/delete allowed only for own draft/pending/rejected expense bills (enforced in routes) */
    transactions: ['create', 'read', 'update', 'delete', 'submit'],
    approvals: ['create', 'read'],
    alerts: ['read', 'update'],
    notifications: ['read', 'update'],
    files: ['create', 'read'],
    chat: CRUD,
    attendance: ['create', 'read', 'update'],
    teams: READ,
    meetings: CRUD,
    leaves: ['create', 'read'],
    /** FOREX designation staff only — assignment enforced in routes */
    forex_requests: ['read', 'update', 'approve', 'submit'],
  },
};

export function can(role: Role, resource: Resource, action: Action): boolean {
  const actions = PERMISSIONS[role]?.[resource];
  return !!actions?.includes(action);
}

export const MFA_REQUIRED_ROLES: Role[] = ['ceo', 'manager', 'finance'];
