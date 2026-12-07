"use client";

import { useActionState, useState } from "react";
import { saveProfileAction, type ProfileActionState } from "@/app/actions/profile";
import { CoachPicker } from "@/components/coach/CoachPicker";
import { StatusBanner } from "@/components/StatusBanner";
import { EMPHASIS_OPTIONS, emphasisLabel } from "@/lib/training-emphasis";
import {
  COMPETITION_STATUS_OPTIONS,
  COACHING_TONE_OPTIONS,
  EQUIPMENT_OPTIONS,
  EXPERIENCE_LEVELS,
  FOCUS_OPTIONS,
  GOAL_OPTIONS,
  LIFT_DAY_OPTIONS,
  TRAINING_FOCUS_OPTIONS,
  OBSTACLE_OPTIONS,
  SESSION_LENGTH_OPTIONS,
  TRAINING_LOCATION_OPTIONS,
  WEEKDAYS,
} from "@/lib/constants";
import { OutsideTrainingFields } from "@/components/profile/OutsideTrainingFields";
import { defaultLiftDays, resolveOutsideDays } from "@/lib/member-plan";
import { moreIntensityVisible } from "@/lib/more-intensity";
import type { ProfileRecord } from "@/lib/profile";
import { timezoneSelectOptions } from "@/lib/timezone";

export function ProfileForm({
  profile,
  email,
}: {
  profile: ProfileRecord;
  email?: string | null;
}) {
  const [trainingFocus, setTrainingFocus] = useState(profile.trainingFocus || "martial_arts_sc");
  const [experienceLevel, setExperienceLevel] = useState(profile.experienceLevel);
  const [competitionStatus, setCompetitionStatus] = useState(profile.competitionStatus);
  const [moreIntensity, setMoreIntensity] = useState(profile.moreIntensity);
  const [dayError, setDayError] = useState("");
  const showMoreIntensity = moreIntensityVisible({ experienceLevel, competitionStatus });
  const [state, action, pending] = useActionState(
    saveProfileAction,
    {} as ProfileActionState,
  );

  return (
    <form
      data-testid="profile-form"
      action={action}
      className="space-y-4 rounded-2xl border border-line bg-card p-5"
      onSubmit={(event) => {
        const days = event.currentTarget.querySelectorAll<HTMLInputElement>(
          'input[name="weeklyAvailability"]:checked',
        );
        if (days.length > 0) {
          setDayError("");
          return;
        }
        event.preventDefault();
        setDayError("Pick at least one day you can train.");
      }}
    >
      <h2 className="text-lg">Training profile</h2>
      <StatusBanner error={dayError || state.error} success={state.success} />

      <section className="space-y-3 rounded-xl border border-line px-3 py-3" data-profile-coach>
        <h3 className="text-sm font-medium">Coach</h3>
        <p className="text-xs text-muted">
          The face and style used in SVG Coach. Saving this profile keeps the choice.
        </p>
        <CoachPicker
          coachId={profile.aiCoachId}
          coachingStyle={profile.coachingStyle}
          idPrefix="profile-coach"
        />
      </section>

      <label className="block">
        <span className="text-sm font-medium">Display name</span>
        <input
          data-testid="profile-display-name"
          name="displayName"
          defaultValue={profile.displayName}
          required
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>

      <fieldset>
        <legend className="text-sm font-medium">Athlete on your Home</legend>
        <p className="mt-1 text-xs text-muted">
          Male or female. This tailors the athlete imagery on your Home.
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="flex items-center gap-3 text-sm">
            <input
              data-testid="profile-athlete-imagery"
              type="radio"
              name="athleteImagery"
              value="male"
              required
              defaultChecked={profile.athleteImagery !== "female"}
              className="h-5 w-5 accent-accent"
            />
            Male
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input
              data-testid="profile-athlete-imagery-2"
              type="radio"
              name="athleteImagery"
              value="female"
              required
              defaultChecked={profile.athleteImagery === "female"}
              className="h-5 w-5 accent-accent"
            />
            Female
          </label>
        </div>
      </fieldset>

      <label className="block">
        <span className="text-sm font-medium">Phone (optional)</span>
        <input
          data-testid="profile-phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={profile.phoneE164}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
        <span className="mt-1 block text-xs text-muted">
          Used only to suggest a match to academy records, together with your last name and
          first initial. US numbers are assumed if you skip the country code.
        </span>
      </label>

      <label className="block">
        <span className="text-sm font-medium">Main goal</span>
        <select
          data-testid="profile-goal-key"
          name="goalKey"
          defaultValue={profile.goalKey || "other"}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        >
          {GOAL_OPTIONS.map((goal) => (
            <option key={goal.value} value={goal.value}>
              {goal.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-medium">More about that goal (optional)</span>
        <textarea
          data-testid="profile-goal-note"
          name="goalNote"
          defaultValue={
            profile.goalKey && profile.goals.startsWith(
              GOAL_OPTIONS.find((goal) => goal.value === profile.goalKey)?.label ?? "___",
            )
              ? profile.goals.replace(/^.+?—\s*/, "")
              : profile.goals
          }
          rows={2}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Experience</span>
        <select
          data-testid="profile-experience-level"
          name="experienceLevel"
          value={experienceLevel}
          onChange={(event) => setExperienceLevel(event.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        >
          {EXPERIENCE_LEVELS.map((level) => (
            <option key={level.value} value={level.value}>
              {level.label}
            </option>
          ))}
        </select>
      </label>

      {showMoreIntensity ? (
        <label className="flex items-start gap-3 rounded-xl border border-line px-3 py-3 text-sm">
          <input
            data-testid="profile-more-intensity"
            type="checkbox"
            name="moreIntensity"
            value="on"
            checked={moreIntensity}
            onChange={(event) => setMoreIntensity(event.target.checked)}
            className="mt-0.5 h-5 w-5 accent-accent"
          />
          <span>
            <span className="font-medium">More intensity</span>
            <span className="mt-1 block text-xs text-muted">
              Heavier targets on the plan. Off until you turn it on. Typical session length still caps the day at 60 minutes.
            </span>
          </span>
        </label>
      ) : null}

      <fieldset>
        <legend className="text-sm font-medium">Training focus</legend>
        <div className="mt-2 grid gap-2">
          {TRAINING_FOCUS_OPTIONS.map((option) => (
            <label key={option.value} className="flex items-center gap-3 text-sm">
              <input
                data-testid={`profile-training-focus-${option.value}`}
                type="radio"
                name="trainingFocus"
                value={option.value}
                checked={trainingFocus === option.value}
                onChange={() => setTrainingFocus(option.value)}
                className="h-5 w-5 accent-accent"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      {trainingFocus === "sc_only" ? (
        <input type="hidden" name="primaryFocus" value={profile.primaryFocus || "general-fitness"} />
      ) : (
        <label className="block">
          <span className="text-sm font-medium">Primary martial art / focus</span>
          <select
            data-testid="profile-primary-focus"
            name="primaryFocus"
            defaultValue={profile.primaryFocus || "mma"}
            className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
          >
            {FOCUS_OPTIONS.map((focus) => (
              <option key={focus.value} value={focus.value}>
                {focus.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block">
        <span className="text-sm font-medium">Lift days per week</span>
        <select
          data-testid="profile-lift-days-per-week"
          name="liftDaysPerWeek"
          defaultValue={String(profile.liftDaysPerWeek ?? defaultLiftDays(profile.experienceLevel, email))}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        >
          {LIFT_DAY_OPTIONS.map((count) => (
            <option key={count} value={count}>
              {count} lift days
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-muted">You will not lift every day.</span>
      </label>

      <label className="block">
        <span className="text-sm font-medium">Striker / grappler emphasis</span>
        <select
          data-testid="profile-training-emphasis"
          name="trainingEmphasis"
          defaultValue={profile.trainingEmphasis || "balanced"}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        >
          {EMPHASIS_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {emphasisLabel(value)}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-muted">
          Tweaks the plyo and accessory block. Lifts stay on the same days.
        </span>
      </label>

      <fieldset>
        <legend className="text-sm font-medium">Equipment you can use</legend>
        <div className="mt-2 grid gap-2">
          {EQUIPMENT_OPTIONS.map((item) => (
            <label key={item} className="flex items-center gap-3 text-sm">
              <input
                data-testid={`profile-equipment-${item}`}
                type="checkbox"
                name="equipment"
                value={item}
                defaultChecked={profile.equipment.includes(item)}
                className="h-5 w-5 accent-accent"
              />
              {item}
            </label>
          ))}
        </div>
      </fieldset>

      <OutsideTrainingFields
        days={resolveOutsideDays({
          outsideTraining: profile.outsideTraining,
          trainingFocus,
          email,
        })}
      />

      <fieldset>
        <legend className="text-sm font-medium">Days you can train</legend>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {WEEKDAYS.map((day) => (
            <label key={day} className="flex items-center gap-3 text-sm">
              <input
                data-testid={`profile-weekly-availability-${day}`}
                type="checkbox"
                name="weeklyAvailability"
                value={day}
                defaultChecked={profile.weeklyAvailability.includes(day)}
                className="h-5 w-5 accent-accent"
              />
              {day}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="block">
        <span className="text-sm font-medium">Sessions per week (optional)</span>
        <input
          data-testid="profile-sessions-per-week"
          name="sessionsPerWeek"
          type="number"
          min={1}
          max={14}
          defaultValue={profile.sessionsPerWeek ?? ""}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Hours per week (optional)</span>
        <input
          data-testid="profile-hours-per-week"
          name="hoursPerWeek"
          type="number"
          min={0}
          max={40}
          defaultValue={profile.hoursPerWeek ?? ""}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>

      <fieldset>
        <legend className="text-sm font-medium">Weight units</legend>
        <input type="hidden" name="preferredUnits" value="lb" />
        <p className="mt-2 text-sm text-muted">Pounds (lb). Loads and body weight use lbs.</p>
      </fieldset>

      <label className="block" data-timezone-field>
        <span className="text-sm font-medium">Time zone</span>
        <select
          name="timeZone"
          data-timezone-select
          defaultValue={profile.timeZone || ""}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        >
          <option value="">Detect from this device</option>
          {timezoneSelectOptions(profile.timeZone).map((zone) => (
            <option key={zone.value} value={zone.value}>
              {zone.label}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-muted">
          Used for today, the week strip, food days, calendar, reminders, and
          streaks. Auto-detected from this device if you have not set one.
        </span>
      </label>

      <label className="block">
        <span className="text-sm font-medium">Training limitations (optional)</span>
        <textarea
          data-testid="profile-training-limitations"
          name="trainingLimitations"
          defaultValue={profile.trainingLimitations}
          rows={2}
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
        <span className="mt-1 block text-xs text-muted">
          Shared with a coach if you request help. SVG Coach will not diagnose or treat.
        </span>
      </label>
      <label className="block">
        <span className="text-sm font-medium">Food preferences</span>
        <textarea
          data-testid="profile-food-preferences"
          name="foodPreferences"
          defaultValue={profile.foodPreferences}
          rows={2}
          placeholder="Example: I eat meat, I skip dairy."
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Allergies or foods to avoid</span>
        <textarea
          data-testid="profile-allergies"
          name="allergies"
          defaultValue={profile.allergies}
          rows={2}
          placeholder="Example: peanuts. Always verify ingredients yourself."
          className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
        />
        <span className="mt-1 block text-xs text-muted">
          Always verify ingredients yourself. Food numbers in this app are estimates.
        </span>
      </label>

      <fieldset className="rounded-xl border border-line p-3">
        <legend className="text-sm font-medium">Deeper profile (optional)</legend>
        <p className="mt-1 text-xs text-muted">
          Same answers as the optional onboarding screen. Weight is display-only in lb — not a
          medical plan.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block text-sm">
            Current weight (lb)
            <input
              data-testid="profile-current-weight"
              name="currentWeight"
              type="number"
              step="0.1"
              min={50}
              max={500}
              defaultValue={profile.currentWeight ?? ""}
              className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
            />
          </label>
          <label className="block text-sm">
            Goal weight (lb)
            <input
              data-testid="profile-goal-weight"
              name="goalWeight"
              type="number"
              step="0.1"
              min={50}
              max={500}
              defaultValue={profile.goalWeight ?? ""}
              className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
            />
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-sm font-medium">Typical session length</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {SESSION_LENGTH_OPTIONS.map((item) => (
              <label key={item.value} className="flex items-center gap-2 text-sm">
                <input
                  data-testid={`profile-session-length-min-${item.value}`}
                  type="radio"
                  name="sessionLengthMin"
                  value={item.value}
                  defaultChecked={profile.sessionLengthMin === item.value}
                  className="h-5 w-5 accent-accent"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-3">
          <legend className="text-sm font-medium">Training location</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {TRAINING_LOCATION_OPTIONS.map((item) => (
              <label key={item.value} className="flex items-center gap-2 text-sm">
                <input
                  data-testid={`profile-training-location-${item.value}`}
                  type="radio"
                  name="trainingLocation"
                  value={item.value}
                  defaultChecked={profile.trainingLocation === item.value}
                  className="h-5 w-5 accent-accent"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-3">
          <legend className="text-sm font-medium">Competition status</legend>
          <div className="mt-2 grid gap-2">
            {COMPETITION_STATUS_OPTIONS.map((item) => (
              <label key={item.value} className="flex items-center gap-3 text-sm">
                <input
                  data-testid={`profile-competition-status-${item.value}`}
                  type="radio"
                  name="competitionStatus"
                  value={item.value}
                  checked={competitionStatus === item.value}
                  onChange={() => setCompetitionStatus(item.value)}
                  className="h-5 w-5 accent-accent"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-3 block text-sm">
          Next fight date (optional)
          <input
            data-testid="profile-next-fight-date"
            name="nextFightDate"
            type="date"
            defaultValue={
              profile.nextFightDate
                ? `${profile.nextFightDate.getFullYear()}-${String(profile.nextFightDate.getMonth() + 1).padStart(2, "0")}-${String(profile.nextFightDate.getDate()).padStart(2, "0")}`
                : ""
            }
            className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
          />
        </label>
        <fieldset className="mt-3">
          <legend className="text-sm font-medium">Preferred coaching tone</legend>
          <div className="mt-2 grid gap-2">
            {COACHING_TONE_OPTIONS.map((item) => (
              <label key={item.value} className="flex items-center gap-3 text-sm">
                <input
                  data-testid={`profile-coaching-tone-${item.value}`}
                  type="radio"
                  name="coachingTone"
                  value={item.value}
                  defaultChecked={profile.coachingTone === item.value}
                  className="h-5 w-5 accent-accent"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-3">
          <legend className="text-sm font-medium">Biggest obstacle</legend>
          <div className="mt-2 grid gap-2">
            {OBSTACLE_OPTIONS.map((item) => (
              <label key={item.value} className="flex items-center gap-3 text-sm">
                <input
                  data-testid={`profile-obstacles-${item.value}`}
                  type="checkbox"
                  name="obstacles"
                  value={item.value}
                  defaultChecked={profile.obstacles.includes(item.value)}
                  className="h-5 w-5 accent-accent"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      <details className="rounded-xl border border-line px-3 py-3">
        <summary className="cursor-pointer text-sm font-medium">Nutrition targets</summary>
      <fieldset className="mt-3">
        <legend className="sr-only">Daily nutrition targets (estimates)</legend>
        <p className="mt-1 text-xs text-muted">
          Used on Home rings. These are your numbers or the starter defaults — not a personalized
          meal plan from a coach.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block text-sm">
            Calories
            <input
              data-testid="profile-calorie-target"
              name="calorieTarget"
              type="number"
              min={800}
              max={5000}
              defaultValue={profile.calorieTarget}
              className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
            />
          </label>
          <label className="block text-sm">
            Protein (g)
            <input
              data-testid="profile-protein-target-g"
              name="proteinTargetG"
              type="number"
              min={40}
              max={400}
              defaultValue={profile.proteinTargetG}
              className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
            />
          </label>
          <label className="block text-sm">
            Carbs (g)
            <input
              data-testid="profile-carbs-target-g"
              name="carbsTargetG"
              type="number"
              min={40}
              max={600}
              defaultValue={profile.carbsTargetG}
              className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
            />
          </label>
          <label className="block text-sm">
            Fat (g)
            <input
              data-testid="profile-fat-target-g"
              name="fatTargetG"
              type="number"
              min={20}
              max={250}
              defaultValue={profile.fatTargetG}
              className="mt-1 w-full rounded-xl border border-line bg-background px-3 py-3"
            />
          </label>
        </div>
      </fieldset>
      </details>

      <label className="flex items-start gap-3 rounded-xl border border-line p-3">
        <input
          data-testid="profile-claims-gym-membership"
          type="checkbox"
          name="claimsGymMembership"
          defaultChecked={profile.claimsGymMembership}
          className="mt-1 h-5 w-5 accent-accent"
        />
        <span className="text-sm">
          Optional. I train at SVG MMA Academy. This does{" "}
          <strong>not</strong> verify membership or change price. You do not
          have to train at SVG to use this app.
        </span>
      </label>

      <div className="rounded-xl border border-line p-3 text-sm text-muted">
        Adult confirmed: {profile.isAdultConfirmed ? "yes" : "no"}. You cannot flip the
        verified-member flag yourself.
      </div>

      <button
        data-testid="profile-save-profile"
        type="submit"
        disabled={pending}
        className="touch-target w-full rounded-full bg-accent text-black disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}
