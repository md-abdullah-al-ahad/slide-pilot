# Lecture 11: Adversarial Search and Game AI

CSE 3207 Artificial Intelligence
Department of CSE, RUET

---

# Lecture Outline

- Types of Games
- Optimal Decisions in Games
- Minimax Algorithm
- Alpha-Beta Pruning
- Expectimax and Imperfect Real-Time Decisions

---

# Games vs. Single-Agent Search

In single-agent search, the environment is deterministic and fully predictable.
In multi-agent adversarial games, an opponent actively minimizes our utility.

- Deterministic vs. stochastic (chance nodes)
- Perfect information vs. imperfect information
- Zero-sum assumption: $U_1(s) + U_2(s) = 0$

---

# Formal Game Definition

A two-player zero-sum game is defined by:

- Initial state $S_0$
- `PLAYER(s)`: defines which player moves in state $s$
- `ACTIONS(s)`: set of legal moves
- `RESULT(s, a)`: transition model defining state after move $a$
- `TERMINAL-TEST(s)`: true when the game is over
- `UTILITY(s, p)`: final numeric value for player $p$ at terminal state $s$

---

# Two-Player Zero-Sum Payoff Intuition

MAX tries to maximize the terminal utility score.
MIN tries to minimize MAX's terminal utility score.

- Optimal play assumes MIN always selects the worst branch for MAX.
- A game tree models alternating MAX and MIN plies down to terminal leaves.

---

# Minimax Value Definition

The minimax value of a state $s$ is the utility for MAX assuming both players play optimally:

$$
\text{MINIMAX}(s) = \begin{cases}
\text{UTILITY}(s) & \text{if TERMINAL-TEST}(s) \\
\max_{a \in \text{ACTIONS}(s)} \text{MINIMAX}(\text{RESULT}(s, a)) & \text{if PLAYER}(s) = \text{MAX} \\
\min_{a \in \text{ACTIONS}(s)} \text{MINIMAX}(\text{RESULT}(s, a)) & \text{if PLAYER}(s) = \text{MIN}
\end{cases}
$$

- Every internal node propagates backed-up minimax values bottom-up.
- Guaranteed optimal against an optimal adversary.

---

# Minimax Pseudocode

```python
def minimax_decision(state):
    return max(actions(state), key=lambda a: min_value(result(state, a)))

def max_value(state):
    if terminal_test(state):
        return utility(state)
    v = float("-inf")
    for a in actions(state):
        v = max(v, min_value(result(state, a)))
    return v

def min_value(state):
    if terminal_test(state):
        return utility(state)
    v = float("inf")
    for a in actions(state):
        v = min(v, max_value(result(state, a)))
    return v
```

---

# Minimax Complexity Analysis

Let $b$ be the branching factor and $m$ be the maximum depth of the game tree:

- Complete: Yes (if the game tree is finite)
- Optimal: Yes (against an optimal opponent)
- Time complexity: $O(b^m)$
- Space complexity: $O(b \cdot m)$ for depth-first exploration or $O(m)$ if actions are generated one at a time

For chess ($b \approx 35$, $m \approx 100$), $O(b^m)$ is completely infeasible without pruning.

---

# Motivation for Alpha-Beta Pruning

Minimax explores every single branch even when an earlier sibling already proves a subtree cannot affect the root choice.

- Maintain two bounds along the search path:
  - $\alpha$: value of the best (highest-value) choice found so far along the path for MAX
  - $\beta$: value of the best (lowest-value) choice found so far along the path for MIN
- Prune immediately when $\alpha \ge \beta$ because the rational opponent will never allow play to reach that subtree.

---

# Alpha-Beta Pruning Algorithm

```python
def alpha_beta_max(state, alpha, beta):
    if terminal_test(state):
        return utility(state)
    v = float("-inf")
    for a in actions(state):
        v = max(v, alpha_beta_min(result(state, a), alpha, beta))
        if v >= beta:
            return v
        alpha = max(alpha, v)
    return v

def alpha_beta_min(state, alpha, beta):
    if terminal_test(state):
        return utility(state)
    v = float("inf")
    for a in actions(state):
        v = min(v, alpha_beta_max(result(state, a), alpha, beta))
        if v <= alpha:
            return v
        beta = min(beta, v)
    return v
```

---

# Move Ordering & Pruning Complexity

Alpha-beta pruning returns the exact same minimax decision while cutting explored nodes dramatically:

- Worst-case move ordering: $O(b^m)$ (no pruning occurs)
- Best-case move ordering (strongest moves searched first): $O(b^{m/2})$
- Effective branching factor drops from $b$ to $\sqrt{b}$
- Random ordering yields roughly $O(b^{3m/4})$ for moderate $b$
- Iterative deepening + killer move heuristics improve ordering in real engines

---

# Heuristic Evaluation & Depth Cutoff

In real games, we cannot search to terminal leaves, so we replace:
- `UTILITY(s)` with a heuristic evaluation function $\text{EVAL}(s)$
- `TERMINAL-TEST(s)` with a `CUTOFF-TEST(s, d)` using depth limit $d$

Linear weighted evaluation: $\text{EVAL}(s) = \sum_{i=1}^k w_i f_i(s)$.
Caution: avoid the horizon effect by applying quiescence search on unstable positions.

---

# Stochastic Games & Expectimax

When games involve dice or random environment outcomes, add CHANCE nodes between MAX and MIN plies:

$$
\text{EXPECTIMAX}(s) = \sum_{r} P(r) \cdot \text{VALUE}(\text{RESULT}(s, r))
$$

- Unlike minimax, pruning is generally unsafe in expectimax unless utility bounds $[U_{\min}, U_{\max}]$ are strictly bounded.
- Linear transformations of utility preserve optimal decisions under expectimax, whereas arbitrary monotonic transforms do not.

---

# Summary

- Minimax guarantees optimal play in two-player zero-sum games at $O(b^m)$ time.
- Alpha-beta pruning cuts complexity to $O(b^{m/2})$ under optimal move ordering while preserving exact results.
- Real-time engines combine cutoff evaluation $\text{EVAL}(s)$, quiescence search, and expectimax for chance.

---

# Thank You

Questions?
