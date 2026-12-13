// Synthetic question bank. Parametric generators give many equivalent variants,
// so students in one class can get different values at the same difficulty.

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface SeedVariant {
  prompt: string;
  options?: string[];
  correct?: number[];
  accepted?: string[];
  explanation: string;
}

export interface SeedQuestion {
  type: 'mcq' | 'msq' | 'short';
  difficulty: Difficulty;
  topic: string;
  variants: SeedVariant[];
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Builds an MCQ from the right answer and three distinct wrong ones, with a stable rotation. */
function mcq(prompt: string, answer: string | number, wrong: (string | number)[], explanation: string, seed: number): SeedVariant {
  const right = String(answer);
  const others = [...new Set(wrong.map(String))].filter((w) => w !== right);
  for (let k = 1; others.length < 3; k++) {
    const candidate = String(Number(right) + k * 2);
    if (!others.includes(candidate)) others.push(candidate);
  }
  const options = others.slice(0, 3);
  const at = seed % 4;
  options.splice(at, 0, right);
  return { prompt, options, correct: [at], explanation };
}

const fixed = (type: 'mcq' | 'msq', difficulty: Difficulty, topic: string, prompt: string,
  options: string[], correct: number[], explanation: string): SeedQuestion =>
  ({ type, difficulty, topic, variants: [{ prompt, options, correct, explanation }] });

export const arrayQuestions: SeedQuestion[] = [
  {
    type: 'mcq', difficulty: 'easy', topic: 'Address calculation',
    variants: range(24).map((k) => {
      const base = 1000 + k * 40, i = 3 + (k % 7), size = 4;
      return mcq(`An integer array starts at address ${base} and each element takes ${size} bytes. What is the address of element at index ${i}?`,
        base + i * size, [base + (i - 1) * size, base + (i + 1) * size, base + i],
        `address = base + index × size = ${base} + ${i} × ${size} = ${base + i * size}.`, k);
    }),
  },
  {
    type: 'mcq', difficulty: 'easy', topic: 'Indexing',
    variants: range(24).map((k) => {
      const a = range(6).map((j) => ((k + 3) * (j + 2)) % 47 + 1 + j * 50);
      const i = 1 + (k % 4);
      return mcq(`Given a = [${a.join(', ')}] with zero-based indexing, what is a[${i}] + a[${i + 1}]?`,
        a[i]! + a[i + 1]!, [a[i - 1]! + a[i]!, a[i + 1]! + (a[i + 2] ?? 0), a[i]!],
        `a[${i}] = ${a[i]} and a[${i + 1}] = ${a[i + 1]}.`, k + 1);
    }),
  },
  {
    type: 'short', difficulty: 'easy', topic: 'Traversal',
    variants: range(20).map((k) => {
      const n = 4 + (k % 4), step = 2 + (k % 5), start = 1 + k;
      const a = range(n).map((j) => start + j * step);
      const sum = a.reduce((x, y) => x + y, 0);
      return { prompt: `What is the sum of all elements of [${a.join(', ')}]? Enter a number.`, accepted: [String(sum)], explanation: `The elements add up to ${sum}.` };
    }),
  },
  {
    type: 'mcq', difficulty: 'medium', topic: 'Insertion',
    variants: range(36).map((k) => {
      const n = 12 + k, i = 2 + (k % 6);
      return mcq(`An array holds ${n} elements and has spare capacity. How many elements must be shifted to insert a new value at index ${i}?`,
        n - i, [i, n, n - i + 1], `Every element from index ${i} to ${n - 1} moves one place right: ${n - i} shifts.`, k + 2);
    }),
  },
  {
    type: 'mcq', difficulty: 'medium', topic: 'Deletion',
    variants: range(36).map((k) => {
      const n = 15 + k, i = 1 + (k % 8);
      return mcq(`An array has ${n} elements. How many elements must be shifted to delete the element at index ${i} and keep the array contiguous?`,
        n - i - 1, [n - i, i, n - 1], `Elements at indexes ${i + 1} to ${n - 1} move left: ${n - i - 1} shifts.`, k + 3);
    }),
  },
  fixed('msq', 'medium', 'Complexity',
    'Which operations on an unsorted array of n elements take O(n) time in the worst case? Select all that apply.',
    ['Searching for a value', 'Reading the element at index i', 'Inserting at the front', 'Deleting the first element'], [0, 2, 3],
    'Indexed access is O(1). Search scans the array; front insertion and deletion shift every element.'),
  {
    type: 'mcq', difficulty: 'hard', topic: 'Row-major layout',
    variants: range(24).map((k) => {
      const rows = 8 + (k % 5), cols = 10 + (k % 6), r = 2 + (k % 4), c = 3 + (k % 5), base = 2000 + 100 * k;
      const at = base + (r * cols + c) * 4;
      return mcq(`A ${rows}×${cols} integer matrix (4 bytes per element) is stored in row-major order from address ${base}. What is the address of m[${r}][${c}] (zero-based)?`,
        at, [base + (c * rows + r) * 4, base + (r * rows + c) * 4, base + (r * cols + c)],
        `address = base + (row × columns + column) × 4 = ${base} + (${r} × ${cols} + ${c}) × 4 = ${at}.`, k);
    }),
  },
  {
    type: 'short', difficulty: 'hard', topic: 'Rotation',
    variants: range(24).map((k) => {
      const a = range(7).map((j) => k * 3 + j + 1);
      const d = 2 + (k % 4), idx = 1 + (k % 3);
      const rotated = [...a.slice(d), ...a.slice(0, d)];
      return { prompt: `The array [${a.join(', ')}] is rotated left by ${d} positions. What value is now at index ${idx}?`,
        accepted: [String(rotated[idx])], explanation: `After rotation the array is [${rotated.join(', ')}].` };
    }),
  },
];

export const introQuestions: SeedQuestion[] = [
  fixed('mcq', 'easy', 'Basics', 'Which of these is a linear data structure?', ['Binary tree', 'Queue', 'Graph', 'Heap'], [1], 'A queue arranges elements in a sequence.'),
  fixed('mcq', 'easy', 'Basics', 'What does an abstract data type (ADT) specify?', ['Memory layout', 'Operations and their behaviour', 'The programming language', 'The CPU used'], [1], 'An ADT defines what operations do, not how they are implemented.'),
  fixed('msq', 'medium', 'Classification', 'Which of these are non-linear data structures?', ['Tree', 'Stack', 'Graph', 'Array'], [0, 2], 'Trees and graphs are hierarchical or networked.'),
  {
    type: 'mcq', difficulty: 'medium', topic: 'Complexity',
    variants: range(16).map((k) => {
      const c = 2 + k, d = 5 + k * 3;
      return mcq(`An algorithm performs exactly ${c}n + ${d} steps. What is its time complexity?`,
        'O(n)', ['O(1)', 'O(n^2)', 'O(log n)'], 'Constants and lower-order terms are dropped.', k);
    }),
  },
  {
    type: 'short', difficulty: 'hard', topic: 'Counting operations',
    variants: range(16).map((k) => {
      const n = 6 + k;
      return { prompt: `How many times does the inner statement run? for i in 0..${n - 1}: for j in i+1..${n - 1}: count++`,
        accepted: [String((n * (n - 1)) / 2)], explanation: `n(n−1)/2 = ${(n * (n - 1)) / 2}.` };
    }),
  },
];

export const linkedListQuestions: SeedQuestion[] = [
  fixed('mcq', 'easy', 'Structure', 'What does each node of a singly linked list store?', ['Only data', 'Data and a pointer to the next node', 'Two child pointers', 'An index'], [1], 'Each node links to its successor.'),
  fixed('mcq', 'easy', 'Complexity', 'What is the cost of inserting at the head of a singly linked list?', ['O(1)', 'O(n)', 'O(log n)', 'O(n^2)'], [0], 'Only the head pointer and one next pointer change.'),
  fixed('msq', 'medium', 'Trade-offs', 'Compared with arrays, which are advantages of linked lists?', ['Constant-time insertion at a known node', 'Constant-time random access', 'No need to shift elements', 'Better cache locality'], [0, 2], 'Linked lists trade random access and locality for cheap splicing.'),
  {
    type: 'short', difficulty: 'medium', topic: 'Traversal',
    variants: range(20).map((k) => {
      const a = range(5).map((j) => k + 10 + j * 4);
      return { prompt: `A list is ${a.join(' → ')}. After deleting the second node, what is the value of the node that follows the head?`,
        accepted: [String(a[2])], explanation: `The head now points to ${a[2]}.` };
    }),
  },
  fixed('mcq', 'hard', 'Two pointers', 'In Floyd’s cycle detection, how fast do the two pointers move per step?', ['1 and 1', '1 and 2', '2 and 4', '1 and n'], [1], 'The fast pointer laps the slow one inside a cycle.'),
];

export const stackQuestions: SeedQuestion[] = [
  fixed('mcq', 'easy', 'Basics', 'A stack follows which access order?', ['FIFO', 'LIFO', 'Priority', 'Random'], [1], 'Last in, first out.'),
  {
    type: 'short', difficulty: 'easy', topic: 'Push and pop',
    variants: range(20).map((k) => {
      const [a, b, c] = [k + 1, k + 8, k + 15];
      return { prompt: `Starting with an empty stack: push ${a}, push ${b}, pop, push ${c}, pop. Which value is now on top?`, accepted: [String(a)], explanation: `Only ${a} remains.` };
    }),
  },
  {
    type: 'short', difficulty: 'medium', topic: 'Postfix evaluation',
    variants: range(20).map((k) => {
      const [a, b, c] = [2 + (k % 6), 3 + (k % 7), 2 + (k % 5)];
      return { prompt: `Evaluate the postfix expression: ${a} ${b} + ${c} *`, accepted: [String((a + b) * c)], explanation: `(${a} + ${b}) × ${c} = ${(a + b) * c}.` };
    }),
  },
  fixed('msq', 'medium', 'Applications', 'Which problems are naturally solved with a stack?', ['Matching brackets', 'Undo history', 'Round-robin scheduling', 'Function call tracking'], [0, 1, 3], 'Round-robin needs a queue.'),
  fixed('mcq', 'hard', 'Sequences', 'Values 1, 2, 3 are pushed in order, with pops allowed at any time. Which output order is impossible?', ['1 2 3', '3 2 1', '3 1 2', '2 1 3'], [2], 'After popping 3, 2 is above 1 and must come out first.'),
];

export const queueQuestions: SeedQuestion[] = [
  fixed('mcq', 'easy', 'Basics', 'A queue follows which access order?', ['LIFO', 'FIFO', 'Random', 'Sorted'], [1], 'First in, first out.'),
  {
    type: 'short', difficulty: 'medium', topic: 'Circular queue',
    variants: range(20).map((k) => {
      const size = 8 + (k % 5), rear = size - 2, add = 3 + Math.floor(k / 5);
      return { prompt: `In a circular queue of size ${size}, rear is at index ${rear}. After ${add} more enqueues (space is available), what index is rear?`,
        accepted: [String((rear + add) % size)], explanation: `(${rear} + ${add}) mod ${size} = ${(rear + add) % size}.` };
    }),
  },
];

export const placementQuestions: Record<'aptitude' | 'logical' | 'quantitative' | 'technical', SeedQuestion[]> = {
  aptitude: range(6).map((g) => ({
    type: 'mcq', difficulty: 'easy', topic: g % 2 ? 'Time and work' : 'Averages',
    variants: range(4).map((k) => {
      if (g % 2) {
        const days = 6 * (g + k + 1);
        return mcq(`A finishes a job in ${days} days and B works at the same rate. Working together, how many days do they need?`,
          days / 2, [days, days * 2, days / 3], 'Two equal workers halve the time.', g + k);
      }
      const mean = 20 + g * 3 + k * 5;
      return mcq(`The average of five consecutive integers is ${mean}. What is the largest of them?`,
        mean + 2, [mean + 4, mean, mean + 1], 'The integers are centred on the average.', g + k);
    }),
  })),
  logical: range(6).map((g) => ({
    type: 'mcq', difficulty: 'medium', topic: 'Number series',
    variants: range(4).map((k) => {
      const start = 2 + g + k, step = 3 + g;
      const seq = range(4).map((j) => start + j * step + (j * (j - 1)) / 2);
      const next = start + 4 * step + 6;
      return mcq(`Find the next term: ${seq.join(', ')}, ?`, next, [next - 1, next + 1, next - step],
        'The differences increase by 1 each time.', g + k);
    }),
  })),
  quantitative: range(6).map((g) => ({
    type: 'short', difficulty: 'medium', topic: 'Percentages',
    variants: range(4).map((k) => {
      const price = 200 * (g + 2) + 100 * k, pct = 10 + 5 * ((g + k) % 4);
      const out = price - (price * pct) / 100;
      return { prompt: `An item priced at ₹${price} is sold at a ${pct}% discount. What is the selling price in rupees?`,
        accepted: [String(out)], explanation: `${price} − ${pct}% of ${price} = ${out}.` };
    }),
  })),
  technical: [
    fixed('mcq', 'easy', 'DBMS', 'Which SQL clause filters grouped rows?', ['WHERE', 'HAVING', 'ORDER BY', 'LIMIT'], [1], 'HAVING applies after GROUP BY.'),
    fixed('mcq', 'easy', 'Networking', 'Which protocol is connection-oriented?', ['UDP', 'TCP', 'IP', 'ICMP'], [1], 'TCP establishes a connection before sending data.'),
    fixed('msq', 'medium', 'Operating systems', 'Which are necessary conditions for deadlock?', ['Mutual exclusion', 'Preemption', 'Hold and wait', 'Circular wait'], [0, 2, 3], 'The fourth condition is no preemption.'),
    fixed('mcq', 'medium', 'OOP', 'Which OOP feature lets one interface have several implementations?', ['Encapsulation', 'Polymorphism', 'Compilation', 'Recursion'], [1], 'Polymorphism dispatches to the right implementation.'),
    fixed('mcq', 'medium', 'DSA', 'What is the worst-case time of binary search on n sorted elements?', ['O(n)', 'O(log n)', 'O(1)', 'O(n log n)'], [1], 'The range halves each step.'),
    fixed('mcq', 'hard', 'DBMS', 'A relation in BCNF requires every determinant to be a…', ['foreign key', 'superkey', 'prime attribute', 'composite key'], [1], 'BCNF: for every non-trivial X → Y, X is a superkey.'),
  ],
};
