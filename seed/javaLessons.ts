// Lesson slides for the demo subject. Diagrams are original SVGs in public/lessons.
import type { SeedModule } from './curriculum.ts';
import { classQuestions, polymorphismQuestions } from './javaQuestions.ts';

const slide = (title: string, body: string) => ({ title, body: body.trim() });

export const classesAndObjects: SeedModule = {
  title: 'Classes and Objects',
  summary: 'Blueprints, instances, memory, constructors and encapsulation in Java.',
  questions: classQuestions,
  materials: [
    slide('The big idea', `
## One blueprint, many objects

A **class** describes what something *has* and what it *does*. An **object** is one real thing built from that description.

![One Car blueprint producing three different car objects](/lessons/blueprint.svg)

| | Class | Object |
| --- | --- | --- |
| What it is | A definition | A thing in memory |
| How many | Written once | As many as you create |
| Example | \`Car\` | your red car, moving at 60 km/h |

> Think of a cookie cutter and the cookies. The cutter is not something you can eat.`),
    slide('Anatomy of a class', `
## Fields and methods

![UML diagram of a Student class showing its name, fields and methods](/lessons/class-anatomy.svg)

\`\`\`java
public class Student {
    // fields: the state of each student
    String name;
    int marks;

    // methods: the behaviour
    void study() {
        marks += 5;
    }

    boolean hasPassed() {
        return marks >= 40;
    }
}
\`\`\``),
    slide('Creating objects', `
## \`new\` builds the object

\`\`\`java
Student asha = new Student();   // declare + create
asha.name = "Asha";
asha.study();                   // call a method on THIS object
\`\`\`

![Five stages in the life of an object, from declaration to garbage collection](/lessons/lifecycle.svg)`),
    slide('Stack and heap', `
## Variables hold references, not objects

\`\`\`java
Student a = new Student();
Student b = new Student();
Student c = a;              // no new object: c points where a points
c.name = "Meera";
System.out.println(a.name); // Meera
\`\`\`

![Stack variables a, b and c pointing to two Student objects on the heap](/lessons/memory.svg)

> **Two** objects, **three** references. Only \`new\` creates an object.`),
    slide('Constructors', `
## Start every object in a valid state

A constructor has the **same name as the class** and **no return type**.

\`\`\`java
public class Student {
    private String name;
    private int marks;

    public Student(String name) {          // constructor
        this.name = name;                  // this.name is the field
        this.marks = 0;
    }

    public Student(String name, int marks) {   // a second one (overloaded)
        this(name);                            // reuse the first
        this.marks = marks;
    }
}
\`\`\`

![What happens, step by step, when new Student is executed](/lessons/constructor.svg)

> Common mistake: writing \`name = name;\` assigns the parameter to itself. The field stays \`null\`.`),
    slide('Encapsulation', `
## Protect the data, expose behaviour

![A capsule with private fields inside and public methods as the only way in](/lessons/encapsulation.svg)

\`\`\`java
public class BankAccount {
    private double balance;                 // nobody outside can touch this

    public void deposit(double amount) {
        if (amount > 0) balance += amount;  // the rule lives in one place
    }

    public double getBalance() {
        return balance;
    }
}
\`\`\`

| Modifier | Same class | Same package | Subclass | Everywhere |
| --- | :---: | :---: | :---: | :---: |
| \`private\` | ✓ | | | |
| *(none)* | ✓ | ✓ | | |
| \`protected\` | ✓ | ✓ | ✓ | |
| \`public\` | ✓ | ✓ | ✓ | ✓ |`),
    slide('static: shared by all', `
## Belongs to the class, not to any one object

![Three Student objects with their own names sharing one static counter](/lessons/static.svg)

\`\`\`java
public class Student {
    static int count = 0;   // one copy for the whole class
    String name;            // one copy per object

    Student(String name) {
        this.name = name;
        count++;
    }
}

new Student("Asha");
new Student("Ravi");
System.out.println(Student.count);  // 2
\`\`\``),
    slide('Check yourself', `
## Before the assignment

1. How many objects does \`Box a = new Box(); Box b = a;\` create?
2. Why does a constructor have no return type?
3. A method changes \`box.width\` on a parameter. Does the caller see it?
4. What is the difference between \`count\` being \`static\` or not?

> Talk it through with your neighbour. Your teacher will open the class assignment when everyone is ready.`),
  ],
};

export const polymorphism: SeedModule = {
  title: 'Polymorphism',
  summary: 'One call, many behaviours: overloading, overriding, dynamic dispatch and interfaces.',
  questions: polymorphismQuestions,
  materials: [
    slide('Many forms', `
## One message, different behaviour

*Poly* means many, *morph* means form. The same method call does the right thing for whichever object receives it.

![The same makeSound call answered differently by a dog, a cat and a cow](/lessons/many-forms.svg)`),
    slide('Inheritance first', `
## \`extends\` creates an "is-a" relationship

![Class hierarchy with Shape as the parent of Circle, Rectangle and Triangle](/lessons/hierarchy.svg)

\`\`\`java
class Shape {
    double area() { return 0; }
}

class Circle extends Shape {
    double r;
    Circle(double r) { this.r = r; }

    @Override
    double area() { return Math.PI * r * r; }
}
\`\`\`

A \`Circle\` **is a** \`Shape\`, so it can be used wherever a \`Shape\` is expected.`),
    slide('Overloading', `
## Compile-time polymorphism

Same method **name**, different **parameter list**, usually in the same class. The compiler picks one before the program runs.

\`\`\`java
class Printer {
    void print(int n)     { System.out.println("int " + n); }
    void print(double d)  { System.out.println("double " + d); }
    void print(String s)  { System.out.println("text " + s); }
}

Printer p = new Printer();
p.print(5);       // int 5
p.print(5.0);     // double 5.0
p.print("five");  // text five
\`\`\`

> Changing only the return type is **not** overloading. It does not compile.`),
    slide('Overriding', `
## Runtime polymorphism

A subclass replaces an inherited method with the **same signature**.

![Side-by-side comparison of overloading and overriding](/lessons/overload-override.svg)

\`\`\`java
class Animal {
    String sound() { return "..."; }
}

class Dog extends Animal {
    @Override                       // lets the compiler check you
    String sound() { return "Woof"; }
}
\`\`\``),
    slide('Upcasting', `
## A parent reference, a child object

\`\`\`java
Shape s = new Circle(2);   // upcasting: automatic and safe
s.area();                  // Circle's area runs
// s.r;                    // error: Shape has no r

if (s instanceof Circle c) {
    System.out.println(c.r);   // downcast, checked
}
\`\`\`

![A Shape reference looking at a Circle object: it can use Shape members only](/lessons/upcasting.svg)`),
    slide('Dynamic dispatch', `
## How Java chooses the method

![Flow chart: the compiler checks the reference type, the JVM runs the object type's method](/lessons/dispatch.svg)

\`\`\`java
Shape[] shapes = { new Circle(1), new Rectangle(2, 3), new Triangle(4, 5) };

for (Shape shape : shapes) {
    System.out.println(shape.area());   // three different methods run
}
\`\`\`

The loop never asks *"which shape are you?"*. Adding a \`Hexagon\` needs **no change** to it.`),
    slide('Interfaces in real life', `
## Program to the contract

![A checkout calling pay on a Payment interface implemented by UPI, card and cash](/lessons/payment.svg)

\`\`\`java
interface Payment {
    void pay(int rupees);
}

class UpiPayment implements Payment {
    public void pay(int rupees) { System.out.println("UPI ₹" + rupees); }
}

class CardPayment implements Payment {
    public void pay(int rupees) { System.out.println("Card ₹" + rupees); }
}

static void checkout(Payment method, int total) {
    method.pay(total);   // works for every current and future method
}
\`\`\``),
    slide('Check yourself', `
## Before the assignment

1. \`Animal a = new Dog(); a.sound();\` — which method runs, and when is that decided?
2. Can a \`static\` method be overridden?
3. Why can't you call \`r\` through a \`Shape\` reference?
4. Where have you seen "one button, many behaviours" in an app you use?

> Your teacher will open the class assignment when everyone is ready.`),
  ],
};
