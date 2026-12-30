export type CameraMode = "fpp" | "tpp" | "top";

export type EmployeeStatus =
  | "idle"
  | "thinking"
  | "coding"
  | "terminal"
  | "research"
  | "done"
  | "error"
  | "firing";

export type ProjectCategory = "web" | "web-games" | "native-games" | "";

export interface ModelOption {
  id: string;
  family: string;
  effort: string;
  label: string;
  role_hint: string;
}

export interface RoomDef {
  id: string;
  name: string;
  department: string;
  color: string;
  description: string;
}

export interface DeskDef {
  id: string;
  room_id: string;
  label: string;
  x: number;
  z: number;
  facing_y: number;
}

export interface ChatTurn {
  sender: "boss" | "employee" | "system" | string;
  text: string;
  timestamp_ms: number;
  conversation_id: string;
  model_id: string;
}

export interface Employee {
  id: string;
  name: string;
  title: string;
  department: string;
  desk_id: string;
  room_id: string;
  model_id: string;
  avatar_color: string;
  shirt_color: string;
  personality: string;
  status: EmployeeStatus | string;
  status_text: string;
  active_tool: string;
  active_conversation_id: string;
  active_project_slug: string;
  active_project_category: ProjectCategory | string;
  total_steps: number;
  total_input_tokens: number;
  total_output_tokens: number;
  tasks_completed: number;
  team_role?: string;
  team_lead_id?: string;
  team_lead_conv_id?: string;
  chat: ChatTurn[];
}

export interface FiredNotice {
  employee_id: string;
  name: string;
  desk_id: string;
  room_id: string;
  avatar_color: string;
  shirt_color: string;
  farewell: string;
  fired_at_ms: number;
}

export interface ProjectInfo {
  slug: string;
  category: string;
  title: string;
  path: string;
  has_index_html: boolean;
  has_run_sh: boolean;
  native_stack: string;
  files: string[];
  assigned_employee_id: string;
  last_conversation_id: string;
  preview_url: string;
  launch_status: string;
}

export interface ContractTemplate {
  id: string;
  title: string;
  category: string;
  department: string;
  native_stack: string;
  prompt: string;
}

export interface CompanyState {
  company_name: string;
  reputation: number;
  next_emp_seq: number;
  next_desk_seq: number;
  antigravity_connected: boolean;
  antigravity_project_id: string;
  rooms: RoomDef[];
  desks: DeskDef[];
  employees: Employee[];
  fired_recent: FiredNotice[];
  projects: ProjectInfo[];
  contracts: ContractTemplate[];
}

export interface ApiOk {
  ok: boolean;
  message: string;
  conversation_id?: string;
  employee_id?: string;
  project_slug?: string;
}

export type InteractTargetType = "employee" | "vacant" | "laptop" | "showroom" | "coffee" | "exit";

export interface InteractTarget {
  type: InteractTargetType;
  id: string;
  label: string;
}

export interface OfficeCallbacks {
  isUiModalOpen?: () => boolean;
  onInteractEmployee: (empId: string) => void;
  onInteractVacantDesk: (deskId: string) => void;
  onOpenLaptop: () => void;
  onOpenShowroom: () => void;
  onDrinkCoffee?: () => void;
  onExitOffice?: () => void;
  onPointerLockChanged?: (locked: boolean) => void;
  onCameraChanged?: (mode: CameraMode) => void;
  onNearbyTarget?: (target: InteractTarget | null) => void;
}
