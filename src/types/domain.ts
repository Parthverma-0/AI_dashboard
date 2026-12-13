export type Role = 'student' | 'teacher' | 'admin';

export interface Me {
  id: string;
  role: Role;
  full_name: string;
  email: string;
  is_active: boolean;
  must_change_password: boolean;
  roll_no: string | null;
  employee_id: string | null;
  department: string | null;
  section: string | null;
  semester: number | null;
  year: number | null;
}

export interface Material { id: string; title: string; body_md: string; file_path: string | null }

export interface SessionView {
  id: string;
  status: 'live' | 'ended';
  assignment_id: string;
  started_at: string;
  subject: string;
  subject_id: string;
  section: string;
  teacher: string;
  unit: string;
  module_id: string;
  module: string;
  focus_monitoring: boolean;
  material_id: string | null;
  module_completed: boolean;
  materials: Material[];
  activity: {
    id: string;
    kind: 'quiz' | 'coding';
    title: string;
    status: 'active' | 'paused' | 'ended';
    coding_problem_id: string | null;
    show_feedback: boolean;
  } | null;
}

export interface PaperQuestion {
  id: string;
  position: number;
  type: 'mcq' | 'msq' | 'short';
  difficulty: string;
  marks: number;
  prompt: string;
  options: { key: number; text: string }[];
  selected: number[];
  text_answer: string;
  feedback: null | {
    is_correct: boolean;
    score: number;
    correct_options: number[];
    accepted_answers: string[];
    explanation: string;
  };
}
