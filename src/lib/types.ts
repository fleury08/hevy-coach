// [AI ASSISTED CODE] Types mirrored from https://developers.hevy.com/openapi.json
// Kept hand-written (not codegen) so the server proxy can narrow what the browser sees.

export type SetType = 'warmup' | 'normal' | 'failure' | 'dropset';

export const MUSCLE_GROUPS = [
	'abdominals',
	'shoulders',
	'biceps',
	'triceps',
	'forearms',
	'quadriceps',
	'hamstrings',
	'calves',
	'glutes',
	'abductors',
	'adductors',
	'lats',
	'upper_back',
	'traps',
	'lower_back',
	'chest',
	'cardio',
	'neck',
	'full_body',
	'other'
] as const;

export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export type ExerciseType =
	| 'weight_reps'
	| 'reps_only'
	| 'bodyweight_reps'
	| 'bodyweight_assisted_reps'
	| 'duration'
	| 'weight_duration'
	| 'distance_duration'
	| 'short_distance_weight';

export type EquipmentCategory =
	| 'none'
	| 'barbell'
	| 'dumbbell'
	| 'kettlebell'
	| 'machine'
	| 'plate'
	| 'resistance_band'
	| 'suspension'
	| 'other';

export interface HevySet {
	index: number;
	type: SetType;
	weight_kg: number | null;
	reps: number | null;
	distance_meters: number | null;
	duration_seconds: number | null;
	rpe: number | null;
	custom_metric: number | null;
}

export interface HevyWorkoutExercise {
	index: number;
	title: string;
	notes: string | null;
	exercise_template_id: string;
	superset_id: number | null;
	sets: HevySet[];
}

export interface HevyWorkout {
	id: string;
	title: string;
	routine_id: string | null;
	description: string | null;
	start_time: string;
	end_time: string;
	updated_at: string;
	created_at: string;
	media?: Array<{ type: 'image' | 'video'; url: string; thumbnail_url?: string }>;
	exercises: HevyWorkoutExercise[];
}

export interface HevyWorkoutEventUpdated {
	type: 'updated';
	workout: HevyWorkout;
}

export interface HevyWorkoutEventDeleted {
	type: 'deleted';
	id: string;
	deleted_at: string;
}

export type HevyWorkoutEvent = HevyWorkoutEventUpdated | HevyWorkoutEventDeleted;

export interface HevyExerciseTemplate {
	id: string;
	title: string;
	type: ExerciseType;
	primary_muscle_group: MuscleGroup;
	secondary_muscle_groups: MuscleGroup[];
	equipment: EquipmentCategory;
	is_custom: boolean;
	thumbnail_url: string | null;
}

export interface HevyRoutineSet {
	index: number;
	type: SetType;
	weight_kg: number | null;
	reps: number | null;
	rep_range?: { start: number; end: number } | null;
	distance_meters: number | null;
	duration_seconds: number | null;
	custom_metric: number | null;
}

export interface HevyRoutineExercise {
	index: number;
	title: string;
	rest_seconds: number | null;
	notes: string | null;
	exercise_template_id: string;
	superset_id: number | null;
	sets: HevyRoutineSet[];
}

export interface HevyRoutine {
	id: string;
	title: string;
	folder_id: number | null;
	updated_at: string;
	created_at: string;
	exercises: HevyRoutineExercise[];
}

export interface HevyRoutineFolder {
	id: number;
	index: number;
	title: string;
	updated_at: string;
	created_at: string;
}

export interface HevyUserInfo {
	id: string;
	username: string;
	name: string;
	url: string;
	weight_unit: 'kg' | 'lbs';
	distance_unit: 'kilometers' | 'miles';
	is_pro: boolean;
}

export interface HevyBodyMeasurement {
	id?: number;
	date: string;
	weight_kg?: number | null;
	lean_mass_kg?: number | null;
	fat_percent?: number | null;
	neck_cm?: number | null;
	shoulder_cm?: number | null;
	chest_cm?: number | null;
	left_bicep_cm?: number | null;
	right_bicep_cm?: number | null;
	abdomen?: number | null;
	waist?: number | null;
	hips?: number | null;
	left_thigh?: number | null;
	right_thigh?: number | null;
	left_calf?: number | null;
	right_calf?: number | null;
	picture_url?: string | null;
	created_at?: string;
}

export interface HevyExerciseHistoryEntry {
	workout_id: string;
	workout_title: string;
	workout_start_time: string;
	workout_end_time: string;
	exercise_template_id: string;
	weight_kg: number | null;
	reps: number | null;
	distance_meters: number | null;
	duration_seconds: number | null;
	rpe: number | null;
	custom_metric: number | null;
	set_type: SetType;
}

/** Body used when creating a routine in Hevy (routines need template ids). */
export interface HevyCreateRoutineExercise {
	exercise_template_id: string;
	superset_id?: number | null;
	rest_seconds?: number | null;
	notes?: string | null;
	sets: Array<{
		type: SetType;
		weight_kg?: number | null;
		reps?: number | null;
		rep_range?: { start: number; end: number } | null;
		distance_meters?: number | null;
		duration_seconds?: number | null;
		custom_metric?: number | null;
	}>;
}

export interface HevyCreateRoutineBody {
	routine: {
		title: string;
		folder_id?: number | null;
		notes?: string | null;
		exercises: HevyCreateRoutineExercise[];
	};
}

// ---------- Local mirror / analytics shapes ----------

export interface WorkoutRow {
	id: string;
	title: string;
	routine_id: string | null;
	description: string | null;
	start_time: string;
	start_date: string;
	end_time: string | null;
	duration_seconds: number | null;
	total_sets: number;
	total_reps: number;
	total_tonnage: number;
	exercise_count: number;
	rpe_avg: number | null;
}

export interface SetRow {
	workout_id: string;
	workout_title: string;
	start_time: string;
	start_date: string;
	exercise_template_id: string;
	exercise_title: string;
	set_index: number;
	type: SetType;
	weight_kg: number | null;
	reps: number | null;
	rpe: number | null;
	distance_meters: number | null;
	duration_seconds: number | null;
	custom_metric: number | null;
}

export interface ExerciseSummaryRow {
	exercise_template_id: string;
	title: string;
	primary_muscle_group: string | null;
	sessions: number;
	sets: number;
	last_performed: string | null;
	last_weight_kg: number | null;
	last_reps: number | null;
	best_weight_kg: number | null;
	est_1rm_kg: number | null;
	prev_1rm_kg: number | null;
	avg_rpe: number | null;
}

export interface MuscleGroupVolumeRow {
	week_start: string;
	muscle_group: string;
	sets: number;
	reps: number;
	tonnage: number;
}
