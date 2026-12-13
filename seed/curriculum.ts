import { arrayQuestions, introQuestions, linkedListQuestions, queueQuestions, stackQuestions, type Difficulty, type SeedQuestion } from './questions.ts';
import { classesAndObjects, polymorphism } from './javaLessons.ts';

export interface SeedProblem {
  title: string;
  difficulty: Difficulty;
  topic: string;
  category: 'course' | 'dsa' | 'programming';
  statement: string;
  javascript: string;
  python: string;
  tests: { stdin: string; expected: string; hidden?: boolean }[];
}

export interface SeedModule {
  title: string;
  summary: string;
  materials: { title: string; body: string }[];
  questions?: SeedQuestion[];
  problems?: SeedProblem[];
}

export interface SeedSubject {
  code: string;
  name: string;
  department: 'CSE' | 'AIML';
  units: { title: string; modules: SeedModule[] }[];
}

const jsStarter = '// readLine() returns the next line of input. Print with console.log().\n';
const pyStarter = '# Use input() to read and print() to write.\n';

const problem = (p: Omit<SeedProblem, 'javascript' | 'python' | 'category'> & Partial<SeedProblem>): SeedProblem =>
  ({ category: 'course', javascript: jsStarter, python: pyStarter, ...p });

const material = (title: string, body: string) => ({ title, body: body.trim() });

export const subjects: SeedSubject[] = [
  {
    code: 'CS301', name: 'Data Structures', department: 'CSE',
    units: [
      {
        title: 'Introduction to Data Structures',
        modules: [
          {
            title: 'Introduction and Fundamentals',
            summary: 'What data structures are, ADTs and complexity.',
            questions: introQuestions,
            materials: [
              material('What is a data structure?', `
A **data structure** is a way of organising data so that the operations you need are efficient.

| Kind | Examples |
| --- | --- |
| Linear | array, linked list, stack, queue |
| Non-linear | tree, graph, heap |

An **abstract data type** (ADT) describes *what* operations exist. A data structure decides *how* they are done.`),
              material('Measuring cost', `
We count how the number of steps grows with the input size *n*.

- **O(1)**: constant, e.g. reading \`a[i]\`
- **O(log n)**: e.g. binary search
- **O(n)**: one pass over the data
- **O(n²)**: every pair

\`\`\`python
total = 0
for x in values:      # n iterations, so O(n)
    total += x
\`\`\``),
            ],
          },
          {
            title: 'Arrays',
            summary: 'Contiguous storage, indexing, insertion and deletion.',
            questions: arrayQuestions,
            materials: [
              material('Contiguous storage', `
An **array** stores elements of one type in consecutive memory locations.

\`\`\`
index     0     1     2     3     4
        +-----+-----+-----+-----+-----+
value   |  12 |   7 |  25 |   3 |  18 |
        +-----+-----+-----+-----+-----+
address  1000  1004  1008  1012  1016
\`\`\`

Because elements are evenly spaced, the address of \`a[i]\` is

> base + i × element_size

so indexed access takes **O(1)** time.`),
              material('Insertion and deletion', `
To insert at index *i*, every element from *i* onwards shifts right. Inserting \`99\` at index 2:

\`\`\`
before  [12, 7, 25, 3, 18, _ ]
shift   [12, 7, _ , 25, 3, 18]
after   [12, 7, 99, 25, 3, 18]
\`\`\`

With *n* elements this is **n − i** shifts. Deleting index *i* shifts **n − i − 1** elements left.`),
              material('Two-dimensional arrays', `
A matrix is stored as one long block. In **row-major order**, rows are laid out one after another:

> address(m[r][c]) = base + (r × columns + c) × element_size`),
            ],
            problems: [
              problem({
                title: 'Sum of an array', difficulty: 'easy', topic: 'Arrays',
                statement: 'The first line contains **n**. The second line contains **n** space-separated integers. Print their sum.\n\n**Example**\n\nInput\n```\n4\n1 2 3 4\n```\nOutput\n```\n10\n```',
                tests: [
                  { stdin: '4\n1 2 3 4', expected: '10' },
                  { stdin: '3\n-5 5 7', expected: '7' },
                  { stdin: '1\n42', expected: '42', hidden: true },
                  { stdin: '5\n100 200 300 400 500', expected: '1500', hidden: true },
                ],
              }),
              problem({
                title: 'Reverse an array', difficulty: 'easy', topic: 'Arrays',
                statement: 'Read **n**, then **n** integers. Print them in reverse order, separated by single spaces.',
                tests: [
                  { stdin: '3\n1 2 3', expected: '3 2 1' },
                  { stdin: '5\n9 8 7 6 5', expected: '5 6 7 8 9', hidden: true },
                  { stdin: '1\n4', expected: '4', hidden: true },
                ],
              }),
              problem({
                title: 'Second largest value', difficulty: 'medium', topic: 'Arrays',
                statement: 'Read **n**, then **n** integers. Print the second largest **distinct** value, or `NONE` if there is none.',
                tests: [
                  { stdin: '5\n3 9 1 9 4', expected: '4' },
                  { stdin: '3\n7 7 7', expected: 'NONE' },
                  { stdin: '4\n-1 -2 -3 -4', expected: '-2', hidden: true },
                  { stdin: '2\n10 20', expected: '10', hidden: true },
                ],
              }),
            ],
          },
          {
            title: 'Linked Lists',
            summary: 'Nodes, pointers and list operations.',
            questions: linkedListQuestions,
            materials: [material('Nodes and links', `
\`\`\`
head
 |
 v
+----+---+    +----+---+    +----+------+
| 12 | o-+--> |  7 | o-+--> | 25 | null |
+----+---+    +----+---+    +----+------+
\`\`\`

Each node stores data and a reference to the next node. Inserting after a known node only rewires two links.`)],
            problems: [problem({
              title: 'Remove duplicates from a sorted list', difficulty: 'medium', topic: 'Linked lists',
              statement: 'Read **n**, then **n** sorted integers representing a linked list. Print the list with duplicates removed.',
              tests: [
                { stdin: '5\n1 1 2 3 3', expected: '1 2 3' },
                { stdin: '4\n5 5 5 5', expected: '5', hidden: true },
                { stdin: '3\n1 2 3', expected: '1 2 3', hidden: true },
              ],
            })],
          },
          {
            title: 'Stacks',
            summary: 'LIFO access and its applications.',
            questions: stackQuestions,
            materials: [material('Last in, first out', `
\`\`\`
 push 5        push 8        pop -> 8
+-----+       +-----+       +-----+
|     |       |  8  | <top  |     |
|  5  | <top  |  5  |       |  5  | <top
+-----+       +-----+       +-----+
\`\`\`

\`push\`, \`pop\` and \`peek\` are all O(1).`)],
            problems: [problem({
              title: 'Balanced brackets', difficulty: 'medium', topic: 'Stacks',
              statement: 'Read one line containing only `()[]{}`. Print `YES` if the brackets are balanced, otherwise `NO`.',
              tests: [
                { stdin: '{[()]}', expected: 'YES' },
                { stdin: '([)]', expected: 'NO' },
                { stdin: '(((', expected: 'NO', hidden: true },
                { stdin: '()[]{}', expected: 'YES', hidden: true },
              ],
            })],
          },
          {
            title: 'Queues',
            summary: 'FIFO access and circular queues.',
            questions: queueQuestions,
            materials: [material('First in, first out', `
\`\`\`
 dequeue <-  [ 3 | 9 | 4 ]  <- enqueue
             front      rear
\`\`\`

A **circular queue** wraps indexes with \`(i + 1) % size\` so freed slots are reused.`)],
          },
        ],
      },
      {
        title: 'Trees and Graphs',
        modules: [
          { title: 'Binary Trees', summary: 'Terminology and traversal.', materials: [material('Terminology', 'A **binary tree** node has at most two children. Traversals: pre-order, in-order, post-order and level-order.')] },
          { title: 'Graphs', summary: 'Representation and search.', materials: [material('Representation', 'A graph can be stored as an **adjacency list** (space O(V + E)) or an **adjacency matrix** (space O(V²)).')] },
        ],
      },
    ],
  },
  {
    code: 'CS302', name: 'Object Oriented Programming in Java', department: 'CSE',
    units: [{ title: 'Core concepts', modules: [classesAndObjects, polymorphism] }],
  },
  {
    code: 'AI301', name: 'Foundations of AI', department: 'AIML',
    units: [{ title: 'Problem Solving', modules: [
      { title: 'State Space Search', summary: 'States, actions and goals.', materials: [material('Search problems', 'A search problem has an initial state, actions, a goal test and path costs.')] },
      { title: 'Heuristic Search', summary: 'Greedy and A*.', materials: [material('A* search', 'A* expands the node with the lowest `f(n) = g(n) + h(n)`.')] },
    ] }],
  },
];

export const practiceProblems: SeedProblem[] = [
  problem({
    title: 'Two sum', category: 'dsa', difficulty: 'easy', topic: 'Hashing',
    statement: 'Line 1: **n target**. Line 2: **n** integers. Print the zero-based indexes `i j` (i < j) of the two values that add to the target. Exactly one answer exists.',
    tests: [
      { stdin: '4 9\n2 7 11 15', expected: '0 1' },
      { stdin: '3 6\n3 2 4', expected: '1 2', hidden: true },
      { stdin: '2 6\n3 3', expected: '0 1', hidden: true },
    ],
  }),
  problem({
    title: 'Maximum subarray sum', category: 'dsa', difficulty: 'medium', topic: 'Dynamic programming',
    statement: 'Read **n**, then **n** integers. Print the largest sum of a non-empty contiguous subarray.',
    tests: [
      { stdin: '9\n-2 1 -3 4 -1 2 1 -5 4', expected: '6' },
      { stdin: '3\n-3 -1 -2', expected: '-1', hidden: true },
      { stdin: '4\n1 2 3 4', expected: '10', hidden: true },
    ],
  }),
  problem({
    title: 'FizzBuzz', category: 'programming', difficulty: 'easy', topic: 'Loops',
    statement: 'Read **n**. For each number 1..n print `Fizz` for multiples of 3, `Buzz` for multiples of 5, `FizzBuzz` for both, else the number. One per line.',
    tests: [
      { stdin: '5', expected: '1\n2\nFizz\n4\nBuzz' },
      { stdin: '15', expected: '1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz', hidden: true },
    ],
  }),
];
