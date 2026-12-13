// Java question banks for the demo modules. Generators give enough equivalent
// variants that a class of 30 can each receive different values.
import type { SeedQuestion, SeedVariant } from './questions.ts';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Multiple choice from the right answer and three wrong ones, rotated by `k`. */
function choose(prompt: string, answer: string, wrong: [string, string, string], explanation: string, k: number): SeedVariant {
  const options: string[] = [...wrong];
  const at = k % 4;
  options.splice(at, 0, answer);
  return { prompt, options, correct: [at], explanation };
}

const typed = (prompt: string, answer: string | number, explanation: string): SeedVariant =>
  ({ prompt, accepted: [String(answer)], explanation });

const many = (type: SeedQuestion['type'], difficulty: SeedQuestion['difficulty'], topic: string,
  make: (k: number) => SeedVariant): SeedQuestion => ({ type, difficulty, topic, variants: range(36).map(make) });

const concept = (difficulty: SeedQuestion['difficulty'], topic: string, prompt: string, options: string[], correct: number[], explanation: string): SeedQuestion =>
  ({ type: correct.length > 1 ? 'msq' : 'mcq', difficulty, topic, variants: [{ prompt, options, correct, explanation }] });

export const classQuestions: SeedQuestion[] = [
  many('short', 'easy', 'Methods and state', (k) => {
    const start = 10 + k, add = 5 + (k % 9);
    return typed(`What does this print?\n\nclass Car {\n    int speed;\n    void accelerate(int by) { speed += by; }\n}\n\nCar c = new Car();\nc.speed = ${start};\nc.accelerate(${add});\nSystem.out.println(c.speed);`,
      start + add, `speed starts at ${start}; accelerate adds ${add}.`);
  }),
  many('short', 'easy', 'Objects and references', (k) => {
    const created = 2 + (k % 6), copies = 1 + Math.floor(k / 6);
    const lines = [
      ...range(created).map((i) => `Student s${i + 1} = new Student();`),
      ...range(copies).map((i) => `Student t${i + 1} = s${(i % created) + 1};`),
    ];
    return typed(`How many Student objects are created by this code? (Type a number.)\n\n${lines.join('\n')}`,
      created, `Only "new" creates an object. ${created} uses of new, so ${created} objects.`);
  }),
  concept('easy', 'Basics', 'Which statement about a class and an object is correct?',
    ['A class is a blueprint; an object is an instance of it', 'An object is a blueprint; a class is an instance of it', 'They are two names for the same thing', 'A class exists only while the program is paused'], [0],
    'The class describes state and behaviour; each object has its own copy of the instance fields.'),
  many('short', 'medium', 'References', (k) => {
    const first = 3 + k, second = 40 + k * 2;
    return typed(`What does this print?\n\nBox a = new Box();\na.width = ${first};\nBox b = a;\nb.width = ${second};\nSystem.out.println(a.width);`,
      second, 'a and b refer to the same object, so a change through b is visible through a.');
  }),
  many('mcq', 'medium', 'Constructors and this', (k) => {
    const value = 5 + k;
    return choose(`What does this print?\n\nclass Counter {\n    int count;\n    Counter(int count) { count = count; }\n}\n\nSystem.out.println(new Counter(${value}).count);`,
      '0', [String(value), 'It does not compile', 'null'],
      'The parameter hides the field, so it assigns to itself. The field keeps its default 0. Use this.count = count.', k);
  }),
  concept('medium', 'Constructors', 'Which statements about Java constructors are true?',
    ['A constructor has the same name as its class', 'A constructor declares the return type void', 'A class can have several constructors', 'Java provides a default constructor only if you write none'], [0, 2, 3],
    'A constructor has no return type at all, not even void.'),
  many('short', 'hard', 'static members', (k) => {
    const n = 3 + (k % 4), step = 2 + Math.floor(k / 4);
    return typed(`What does this print?\n\nclass Ticket {\n    static int total = 0;\n    int number;\n    Ticket() { total += ${step}; number = total; }\n}\n\nTicket first = new Ticket();\n${range(n - 1).map(() => 'new Ticket();').join('\n')}\nSystem.out.println(first.number + Ticket.total);`,
      step + n * step, `total is shared and ends at ${n * step}; first.number was copied when total was ${step}.`);
  }),
  many('short', 'hard', 'Passing objects', (k) => {
    const inside = 20 + k, later = 100 + k;
    return typed(`What does this print?\n\nstatic void change(Box box) {\n    box.width = ${inside};\n    box = new Box();\n    box.width = ${later};\n}\n\nBox mine = new Box();\nmine.width = 1;\nchange(mine);\nSystem.out.println(mine.width);`,
      inside, 'Java passes the reference by value. The first line changes your object; reassigning the parameter does not.');
  }),
];

const ANIMALS: [string, string][] = [['Dog', 'Woof'], ['Cat', 'Meow'], ['Cow', 'Moo'], ['Duck', 'Quack'], ['Sheep', 'Baa'], ['Lion', 'Roar'], ['Horse', 'Neigh']];

export const polymorphismQuestions: SeedQuestion[] = [
  many('mcq', 'easy', 'Method overriding', (k) => {
    // Every ordered pair of different animals, so no two versions read the same.
    const i = k % 7, j = (i + 1 + Math.floor(k / 7)) % 7;
    const [first, x] = ANIMALS[i]!, [second, y] = ANIMALS[j]!;
    const type = (name: string, sound: string) => `class ${name} extends Animal {\n    @Override\n    String sound() { return "${sound}"; }\n}`;
    return choose(`What does this print?\n\nclass Animal {\n    String sound() { return "..."; }\n}\n${type(first, x)}\n${type(second, y)}\n\nAnimal a = new ${first}();\nAnimal b = new ${second}();\nSystem.out.println(a.sound() + " " + b.sound());`,
      `${x} ${y}`, [`${y} ${x}`, '... ...', 'It does not compile'], 'Each object runs its own class\'s sound(), even through an Animal variable.', k);
  }),
  many('short', 'easy', 'Method overloading', (k) => {
    const a = 2 + (k % 6), b = 3 + Math.floor(k / 6);
    return typed(`What does this print?\n\nstatic int area(int side) { return side * side; }\nstatic int area(int w, int h) { return w * h; }\n\nSystem.out.println(area(${a}) + area(${a}, ${b}));`,
      a * a + a * b, `area(${a}) is ${a * a}; area(${a}, ${b}) is ${a * b}. The argument list picks the method.`);
  }),
  concept('easy', 'Kinds of polymorphism', 'Which is resolved while the program is running?',
    ['Method overloading', 'Method overriding', 'Choosing a variable name', 'Importing a package'], [1],
    'Overriding uses dynamic dispatch: the JVM looks at the real object. Overloading is chosen by the compiler.'),
  many('mcq', 'medium', 'Fields versus methods', (k) => {
    const p = 10 + k, c = 60 + k;
    return choose(`What does this print?\n\nclass Parent {\n    int x = ${p};\n    int get() { return x; }\n}\nclass Child extends Parent {\n    int x = ${c};\n    @Override\n    int get() { return x; }\n}\n\nParent ref = new Child();\nSystem.out.println(ref.x + " " + ref.get());`,
      `${p} ${c}`, [`${c} ${c}`, `${p} ${p}`, `${c} ${p}`], 'Fields follow the reference type; overridden methods follow the object type.', k);
  }),
  many('short', 'medium', 'Using super', (k) => {
    const base = 100 + k * 5, extra = 10 + (k % 7);
    return typed(`What does this print?\n\nclass Staff {\n    int pay() { return ${base}; }\n}\nclass Manager extends Staff {\n    @Override\n    int pay() { return super.pay() + ${extra}; }\n}\n\nStaff s = new Manager();\nSystem.out.println(s.pay());`,
      base + extra, `Manager.pay() runs, and super.pay() contributes ${base}.`);
  }),
  concept('medium', 'Rules of overriding', 'Which of these methods cannot be overridden?',
    ['static methods', 'final methods', 'private methods', 'public instance methods'], [0, 1, 2],
    'static methods are hidden rather than overridden, final forbids it, and private methods are not inherited.'),
  many('short', 'hard', 'Dynamic dispatch', (k) => {
    const s = 2 + (k % 6), w = 3 + Math.floor(k / 6);
    return typed(`What does this print?\n\ninterface Shape { int area(); }\nclass Square implements Shape {\n    public int area() { return ${s} * ${s}; }\n}\nclass Rect implements Shape {\n    public int area() { return ${s} * ${w}; }\n}\n\nShape[] shapes = { new Square(), new Rect(), new Square() };\nint total = 0;\nfor (Shape shape : shapes) total += shape.area();\nSystem.out.println(total);`,
      2 * s * s + s * w, `Each element runs its own area(): ${s * s} + ${s * w} + ${s * s}.`);
  }),
  many('mcq', 'hard', 'Calls from constructors', (k) => {
    const size = 4 + k;
    return choose(`What does this print?\n\nclass Base {\n    Base() { show(); }\n    void show() { System.out.print("base"); }\n}\nclass Derived extends Base {\n    int size = ${size};\n    @Override\n    void show() { System.out.print(size); }\n}\n\nnew Derived();`,
      '0', [String(size), 'base', 'It does not compile'],
      `The overridden show() runs while Base is still being constructed, before size is set to ${size}.`, k);
  }),
];
