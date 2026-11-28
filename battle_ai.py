#!/usr/bin/env python3
"""BattleAI - situation-dependent battle judgment layer.

This module is the "battle AI" layer, separated from the machine
capability values. The tactics JSON only carries what the machine
*can* do (firepower cap, speed / turn-rate self-limits); everything
about what the machine *should* do in a given situation is decided
here. RefBot feeds a snapshot of the battle situation to
`BattleAI.decide()` every turn and acts on the returned decision:

  - retreat:         whether to break off and flee
  - aggression:      0.0 .. 1.0, how hard to press (chase speed etc.)
  - target_distance: engagement distance to maintain (units)
  - movement_style:  orbit | seesaw | chase | wall
  - radar_mode:      lock | spin

The judgments combine several conditions - energy balance against
the enemy, distance, recent damage taken, wall proximity, and the
machine's own firepower capability - instead of fixed parameters.
A small amount of state (retreat hysteresis) is kept so the bot
does not flicker in and out of retreat mode.

See battle-ai.md for the design notes and the capability/judgment
boundary.
"""
from dataclasses import dataclass


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


@dataclass
class Situation:
    own_energy: float      # 0..100
    enemy_energy: float    # 0..100 (last scanned value)
    distance: float        # units to the enemy
    recent_damage: float   # bullet damage taken in the recent window
    firepower: float       # capability: gun power cap (0.1..3.0)
    wall_distance: float   # distance to the nearest wall


@dataclass
class Decision:
    retreat: bool
    aggression: float        # 0.0 .. 1.0
    target_distance: float   # engagement distance to maintain
    movement_style: str      # orbit | seesaw | chase | wall
    radar_mode: str          # lock | spin
    reason: str              # short tag describing the main driver


class BattleAI:
    """Stateful per-bot judgment. Call reset() at each round start."""

    # --- retreat entry thresholds -------------------------------------
    DESPERATE_ENERGY = 12.0     # at/below this, survival comes first
    DESPERATE_MARGIN = 5.0      # ...unless the enemy is nearly as weak
    LOSING_ENERGY = 30.0        # clearly losing the exchange
    LOSING_ADVANTAGE = -20.0    # own - enemy energy at/below this
    LOSING_MAX_DISTANCE = 400.0 # only break off if the enemy is in range
    UNDER_FIRE_DAMAGE = 12.0    # recent damage that counts as "pounded"
    UNDER_FIRE_ENERGY = 45.0    # ...while own energy is at/below this
    FINISH_ENERGY = 8.0         # enemy at/below this: press, don't flee

    # --- retreat exit (hysteresis) ------------------------------------
    EXIT_ADVANTAGE = -5.0       # stop retreating once nearly even

    # --- aggression / distance shaping --------------------------------
    ADVANTAGE_SCALE = 60.0      # energy advantage mapped onto 0..1
    MIN_AGGRESSION = 0.1
    FINISH_BOOST_ENERGY = 15.0  # enemy weak enough to chase down
    HEAVY_FIRE_DAMAGE = 15.0    # recent damage that tempers aggression
    DISTANCE_SWING = 0.3        # +/-30% target distance by advantage
    MIN_TARGET_DISTANCE = 60.0
    MAX_TARGET_DISTANCE = 600.0

    # --- movement style / radar selection -----------------------------
    CHASE_ADVANTAGE = 15.0      # press with chase when ahead by this
    WALL_STYLE_DISTANCE = 70.0  # near a wall ...
    WALL_STYLE_ADVANTAGE = -10.0  # ... and behind: hug the wall
    SEESAW_DAMAGE = 5.0         # even shootout + taking fire: be evasive
    RADAR_SPIN_DISTANCE = 450.0  # too far for a reliable lock: sweep

    def __init__(self) -> None:
        self.retreating = False

    def reset(self) -> None:
        self.retreating = False

    # ------------------------------------------------------------------
    def decide(self, s: Situation) -> Decision:
        advantage = s.own_energy - s.enemy_energy  # >0: we are ahead

        retreat, reason = self._retreat_decision(s, advantage)
        aggression = self._aggression(s, advantage, retreat)
        target_distance = self._target_distance(s, advantage, retreat)
        movement_style = self._movement_style(s, advantage, retreat)
        radar_mode = self._radar_mode(s, retreat)
        if not retreat and reason == "engage":
            reason = f"engage-{movement_style}"
        return Decision(
            retreat=retreat,
            aggression=aggression,
            target_distance=target_distance,
            movement_style=movement_style,
            radar_mode=radar_mode,
            reason=reason,
        )

    # ------------------------------------------------------------------
    def _retreat_decision(self, s: Situation, advantage: float) -> tuple[bool, str]:
        # Finish-them exception: a nearly-dead enemy is worth pressing
        # even at low energy, as long as we are not clearly weaker.
        can_finish = (
            s.enemy_energy <= self.FINISH_ENERGY
            and s.own_energy > s.enemy_energy
        )

        if self.retreating:
            # Hysteresis: stay in retreat until the balance recovers
            # or the enemy becomes finishable.
            if can_finish or advantage >= self.EXIT_ADVANTAGE:
                self.retreating = False
                return False, "retreat-exit"
            return True, "retreat-hold"

        if can_finish:
            return False, "finish"

        # Desperate: very low energy and the enemy is clearly stronger.
        if (
            s.own_energy <= self.DESPERATE_ENERGY
            and s.enemy_energy > s.own_energy + self.DESPERATE_MARGIN
        ):
            self.retreating = True
            return True, "desperate"

        # Losing the exchange badly while the enemy is in range.
        if (
            s.own_energy <= self.LOSING_ENERGY
            and advantage <= self.LOSING_ADVANTAGE
            and s.distance <= self.LOSING_MAX_DISTANCE
        ):
            self.retreating = True
            return True, "losing"

        # Taking heavy recent fire while behind: break contact.
        if (
            s.recent_damage >= self.UNDER_FIRE_DAMAGE
            and advantage < 0
            and s.own_energy <= self.UNDER_FIRE_ENERGY
        ):
            self.retreating = True
            return True, "under-fire"

        return False, "engage"

    # ------------------------------------------------------------------
    def _aggression(self, s: Situation, advantage: float, retreat: bool) -> float:
        # Base: linear in the energy advantage (+30 -> 1.0, -30 -> 0.0).
        aggression = clamp(
            0.5 + advantage / self.ADVANTAGE_SCALE, self.MIN_AGGRESSION, 1.0
        )

        # Chase down a weak enemy when we are ahead.
        if s.enemy_energy <= self.FINISH_BOOST_ENERGY and advantage > 0:
            aggression = max(aggression, 0.9)

        # Close the gap when ahead but far away.
        base = self._base_distance(s.firepower)
        if advantage >= 0 and s.distance > base * 1.5:
            aggression = max(aggression, 0.7)

        # Don't charge into heavy fire while behind.
        if s.recent_damage >= self.HEAVY_FIRE_DAMAGE and advantage < 0:
            aggression *= 0.6

        if retreat:
            aggression = min(aggression, 0.2)

        return clamp(aggression, self.MIN_AGGRESSION, 1.0)

    # ------------------------------------------------------------------
    @staticmethod
    def _base_distance(firepower: float) -> float:
        """Engagement distance implied by the gun capability.

        Bullet speed is 20 - 3*power, so a heavier gun shoots slower
        bullets and must fight closer to hit reliably; a light gun
        can afford to keep its distance.
        """
        return clamp(420.0 - 90.0 * firepower, 120.0, 380.0)

    def _target_distance(self, s: Situation, advantage: float, retreat: bool) -> float:
        base = self._base_distance(s.firepower)
        if retreat:
            return clamp(
                base * 2.0, self.MIN_TARGET_DISTANCE, self.MAX_TARGET_DISTANCE
            )
        # Ahead: close in. Behind: open up. +/-30% at advantage +/-50.
        swing = clamp(advantage / 50.0, -1.0, 1.0) * self.DISTANCE_SWING
        return clamp(
            base * (1.0 - swing),
            self.MIN_TARGET_DISTANCE, self.MAX_TARGET_DISTANCE,
        )

    # ------------------------------------------------------------------
    def _movement_style(self, s: Situation, advantage: float, retreat: bool) -> str:
        if retreat:
            return "orbit"  # unused: retreat movement overrides the style
        if advantage >= self.CHASE_ADVANTAGE:
            return "chase"  # ahead: press the attack
        if (
            s.wall_distance < self.WALL_STYLE_DISTANCE
            and advantage < self.WALL_STYLE_ADVANTAGE
        ):
            return "wall"   # cornered and behind: run along the wall
        if abs(advantage) <= 10.0 and s.recent_damage >= self.SEESAW_DAMAGE:
            return "seesaw"  # even shootout under fire: stay unpredictable
        return "orbit"      # default: circle at the target distance

    # ------------------------------------------------------------------
    def _radar_mode(self, s: Situation, retreat: bool) -> str:
        if retreat:
            return "spin"   # breaking contact: sweep for awareness
        if s.distance > self.RADAR_SPIN_DISTANCE:
            return "spin"   # too far for a reliable lock
        return "lock"
