// Structured Skill Lab Curriculum for Coding Studio and Finance Studio.
// Pure educational catalog + verified test cases + synthetic learning datasets.

const CODING_EXERCISES = {
  fund_io_sum: {
    exerciseId: 'fund_io_sum',
    pathId: 'fundamentals',
    title: 'Sum of Two Integers (Input & Output)',
    language: 'python',
    prompt: 'Read two integers from input (one per line) and print their sum.',
    hints: [
      'Use input() twice and convert each value with int().',
      'Compute total = a + b, then print(total).'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'a = int(input())\nb = int(input())\n# Print the sum of a and b\n' }
    ],
    testCases: [
      { stdin: '4\n7\n', expectedStdout: '11', isHidden: false },
      { stdin: '-3\n10\n', expectedStdout: '7', isHidden: false },
      { stdin: '105\n295\n', expectedStdout: '400', isHidden: true }
    ]
  },
  fund_loop_1_10: {
    exerciseId: 'fund_loop_1_10',
    pathId: 'fundamentals',
    title: 'Print Numbers from 1 to N Using a Loop',
    language: 'python',
    prompt: 'Read an integer N from input and print numbers from 1 to N, each on a new line.',
    hints: [
      'A for loop with range(1, n + 1) visits every integer starting at 1 up to n.',
      'Ensure you print each value inside the loop body.'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'n = int(input())\n# Write a loop to print 1 through n\n' }
    ],
    testCases: [
      { stdin: '3\n', expectedStdout: '1\n2\n3', isHidden: false },
      { stdin: '5\n', expectedStdout: '1\n2\n3\n4\n5', isHidden: true }
    ]
  },
  c_hello_vars: {
    exerciseId: 'c_hello_vars',
    pathId: 'c_programming',
    title: 'Rectangle Area in C (Typed Variables)',
    language: 'c',
    prompt: 'Read two integers length and width via scanf and print Area=<value>.',
    hints: [
      'Declare int length, width; and read with scanf("%d %d", &length, &width);',
      'Use printf("Area=%d\\n", length * width);'
    ],
    starterFiles: [
      { path: 'main.c', isEntry: true, content: '#include <stdio.h>\n\nint main(void) {\n  int length = 0, width = 0;\n  if (scanf("%d %d", &length, &width) == 2) {\n    // Print Area=<value>\n  }\n  return 0;\n}\n' }
    ],
    testCases: [
      { stdin: '5 4\n', expectedStdout: 'Area=20', isHidden: false },
      { stdin: '12 9\n', expectedStdout: 'Area=108', isHidden: true }
    ]
  },
  c_pointer_swap: {
    exerciseId: 'c_pointer_swap',
    pathId: 'c_programming',
    title: 'Swap Two Numbers Using C Pointers',
    language: 'c',
    prompt: 'Implement swap(int *a, int *b) so the program prints the swapped numbers separated by a space.',
    hints: [
      'Store *a in a temporary int temp before overwriting *a = *b.',
      'Assign *b = temp at the end of swap().'
    ],
    starterFiles: [
      { path: 'main.c', isEntry: true, content: '#include <stdio.h>\n\nvoid swap(int *a, int *b) {\n  // Swap values stored at addresses a and b\n}\n\nint main(void) {\n  int x, y;\n  if (scanf("%d %d", &x, &y) == 2) {\n    swap(&x, &y);\n    printf("%d %d\\n", x, y);\n  }\n  return 0;\n}\n' }
    ],
    testCases: [
      { stdin: '10 25\n', expectedStdout: '25 10', isHidden: false },
      { stdin: '-4 9\n', expectedStdout: '9 -4', isHidden: true }
    ]
  },
  py_dict_freq: {
    exerciseId: 'py_dict_freq',
    pathId: 'python',
    title: 'Word Counter with Python Dictionaries',
    language: 'python',
    prompt: 'Read a line of space-separated lowercase words and print each unique word sorted alphabetically as word:count.',
    hints: [
      'Split the input line with input().split().',
      'Use a dictionary counts[w] = counts.get(w, 0) + 1 and loop over sorted(counts).'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'words = input().split()\ncounts = {}\n# Build dictionary frequency and print sorted lines as word:count\n' }
    ],
    testCases: [
      { stdin: 'code learn code\n', expectedStdout: 'code:2\nlearn:1', isHidden: false },
      { stdin: 'apple ant apple ant apple\n', expectedStdout: 'ant:2\napple:3', isHidden: true }
    ]
  },
  java_sum_method: {
    exerciseId: 'java_sum_method',
    pathId: 'java',
    title: 'Even Array Sum Method in Java',
    language: 'java',
    prompt: 'Read N followed by N integers. Write sumEvens(int[] nums) and print the sum of even numbers.',
    hints: [
      'Check if (x % 2 == 0) inside the loop over nums.',
      'Return the accumulated sum from sumEvens.'
    ],
    starterFiles: [
      {
        path: 'Main.java',
        isEntry: true,
        content: 'import java.util.*;\n\npublic class Main {\n  public static int sumEvens(int[] nums) {\n    int sum = 0;\n    // Sum only even integers\n    return sum;\n  }\n\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    int n = sc.nextInt();\n    int[] nums = new int[n];\n    for (int i = 0; i < n; i++) nums[i] = sc.nextInt();\n    System.out.println(sumEvens(nums));\n  }\n}\n'
      }
    ],
    testCases: [
      { stdin: '5\n1 2 3 4 5\n', expectedStdout: '6', isHidden: false },
      { stdin: '4\n7 9 11 10\n', expectedStdout: '10', isHidden: true }
    ]
  },
  web_calc_check: {
    exerciseId: 'web_calc_check',
    pathId: 'web_dev',
    title: 'JavaScript Discount Function (Multi-File / Logic)',
    language: 'javascript',
    prompt: 'Read price and discount percentage (two lines) via stdin and output final price rounded to 2 decimals.',
    hints: [
      'Compute finalPrice = price * (1 - discountPct / 100).',
      'Use finalPrice.toFixed(2) and console.log().'
    ],
    starterFiles: [
      {
        path: 'main.js',
        isEntry: true,
        content: 'const fs = require("fs");\nconst lines = fs.readFileSync(0, "utf8").trim().split(/\\s+/);\nconst price = Number(lines[0]);\nconst disc = Number(lines[1]);\n// Print final price formatted to 2 decimal places\n'
      }
    ],
    testCases: [
      { stdin: '1000\n15\n', expectedStdout: '850.00', isHidden: false },
      { stdin: '250\n10\n', expectedStdout: '225.00', isHidden: true }
    ]
  },
  dsa_binary_search: {
    exerciseId: 'dsa_binary_search',
    pathId: 'dsa',
    title: 'Binary Search in O(log n)',
    language: 'python',
    prompt: 'First line: N. Second line: N sorted integers. Third line: target. Print 0-based index of target or -1.',
    hints: [
      'Maintain low = 0 and high = n - 1 pointers.',
      'Compute mid = (low + high) // 2; narrow left or right half cleanly.'
    ],
    starterFiles: [
      {
        path: 'main.py',
        isEntry: true,
        content: 'n = int(input())\narr = list(map(int, input().split()))\ntarget = int(input())\n# Return 0-based index using binary search or -1\n'
      }
    ],
    testCases: [
      { stdin: '5\n2 4 6 8 10\n8\n', expectedStdout: '3', isHidden: false },
      { stdin: '4\n1 3 5 7\n6\n', expectedStdout: '-1', isHidden: true }
    ]
  },
  fund_even_odd: {
    exerciseId: 'fund_even_odd',
    pathId: 'fundamentals',
    title: 'Classify Even vs Odd Number',
    language: 'python',
    prompt: 'Read one integer from input. Print EVEN if divisible by 2, otherwise print ODD.',
    hints: [
      'Use the modulo operator n % 2 to find the remainder after dividing by 2.',
      'if n % 2 == 0: print("EVEN") else: print("ODD")'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'n = int(input())\n# Print EVEN or ODD\n' }
    ],
    testCases: [
      { stdin: '14\n', expectedStdout: 'EVEN', isHidden: false },
      { stdin: '9\n', expectedStdout: 'ODD', isHidden: true }
    ]
  },
  fund_list_max: {
    exerciseId: 'fund_list_max',
    pathId: 'fundamentals',
    title: 'Find Maximum Value Without max()',
    language: 'python',
    prompt: 'Read a line of space-separated integers and print the largest number using a loop and a function.',
    hints: [
      'Initialize best = nums[0], then compare each item x in nums.',
      'Update best = x whenever x > best.'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'nums = list(map(int, input().split()))\ndef find_max(arr):\n    best = arr[0]\n    # Loop through arr and update best\n    return best\n\nprint(find_max(nums))\n' }
    ],
    testCases: [
      { stdin: '3 19 7 42 5\n', expectedStdout: '42', isHidden: false },
      { stdin: '-12 -4 -99 -1\n', expectedStdout: '-1', isHidden: true }
    ]
  },
  c_factorial_loop: {
    exerciseId: 'c_factorial_loop',
    pathId: 'c_programming',
    title: 'Compute Factorial Using Loops in C',
    language: 'c',
    prompt: 'Read a positive integer n (1..12) and print n! as a single integer.',
    hints: [
      'Use long long fact = 1; and multiply inside for (int i = 2; i <= n; i++).',
      'Print using printf("%lld\\n", fact);'
    ],
    starterFiles: [
      { path: 'main.c', isEntry: true, content: '#include <stdio.h>\n\nint main(void) {\n  int n = 1;\n  if (scanf("%d", &n) == 1) {\n    long long fact = 1;\n    // Multiply 1..n in a for loop\n    printf("%lld\\n", fact);\n  }\n  return 0;\n}\n' }
    ],
    testCases: [
      { stdin: '5\n', expectedStdout: '120', isHidden: false },
      { stdin: '7\n', expectedStdout: '5040', isHidden: true }
    ]
  },
  c_array_max: {
    exerciseId: 'c_array_max',
    pathId: 'c_programming',
    title: 'Largest Element in a C Array',
    language: 'c',
    prompt: 'Read n followed by n integers into an array and print the largest value.',
    hints: [
      'Start int best = arr[0]; after reading all elements.',
      'Loop i from 1 to n-1 and replace best when arr[i] > best.'
    ],
    starterFiles: [
      { path: 'main.c', isEntry: true, content: '#include <stdio.h>\n\nint main(void) {\n  int n; if (scanf("%d", &n) != 1) return 0;\n  int arr[100];\n  for (int i = 0; i < n; i++) scanf("%d", &arr[i]);\n  int best = arr[0];\n  // Find largest integer in arr\n  printf("%d\\n", best);\n  return 0;\n}\n' }
    ],
    testCases: [
      { stdin: '4\n8 25 14 3\n', expectedStdout: '25', isHidden: false },
      { stdin: '3\n-5 -2 -9\n', expectedStdout: '-2', isHidden: true }
    ]
  },
  py_safe_div: {
    exerciseId: 'py_safe_div',
    pathId: 'python',
    title: 'Exception-Safe Calculator Division',
    language: 'python',
    prompt: 'Read two tokens a and b. Print round(float(a)/float(b), 2), or ZERO_DIV if b is 0, or BAD_INPUT if non-numeric.',
    hints: [
      'Wrap conversion and division inside a try: block.',
      'Catch ZeroDivisionError and ValueError cleanly with except blocks.'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'raw_a = input().strip()\nraw_b = input().strip()\n# Use try / except ValueError / except ZeroDivisionError\n' }
    ],
    testCases: [
      { stdin: '10\n4\n', expectedStdout: '2.5', isHidden: false },
      { stdin: '10\n0\n', expectedStdout: 'ZERO_DIV', isHidden: false },
      { stdin: 'abc\n5\n', expectedStdout: 'BAD_INPUT', isHidden: true }
    ]
  },
  py_oop_bank: {
    exerciseId: 'py_oop_bank',
    pathId: 'python',
    title: 'OOP Wallet Class in Python',
    language: 'python',
    prompt: 'Read deposit and withdraw integers. Implement Wallet.deposit() and Wallet.withdraw() (ignore negative or overdraft) and print final balance.',
    hints: [
      'Inside __init__, store self.balance = 0.',
      'In withdraw(amount), check if 0 < amount <= self.balance before subtracting.'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'class Wallet:\n    def __init__(self):\n        self.balance = 0\n    def deposit(self, amt):\n        # Add amt if amt > 0\n        pass\n    def withdraw(self, amt):\n        # Subtract amt only if amt <= self.balance\n        pass\n\nw = Wallet()\nw.deposit(int(input()))\nw.withdraw(int(input()))\nprint(w.balance)\n' }
    ],
    testCases: [
      { stdin: '500\n200\n', expectedStdout: '300', isHidden: false },
      { stdin: '100\n400\n', expectedStdout: '100', isHidden: true }
    ]
  },
  java_oop_rect: {
    exerciseId: 'java_oop_rect',
    pathId: 'java',
    title: 'OOP Encapsulation: Rectangle Class',
    language: 'java',
    prompt: 'Read width and height integers, construct a Rectangle object, and print area() and perimeter() separated by space.',
    hints: [
      'Create class Rectangle with constructor this.w = w; this.h = h;',
      'Add public int area() and public int perimeter() methods.'
    ],
    starterFiles: [
      { path: 'Main.java', isEntry: true, content: 'import java.util.*;\n\nclass Rectangle {\n  private int w, h;\n  Rectangle(int w, int h) { this.w = w; this.h = h; }\n  int area() { return 0; }\n  int perimeter() { return 0; }\n}\n\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    Rectangle r = new Rectangle(sc.nextInt(), sc.nextInt());\n    System.out.println(r.area() + " " + r.perimeter());\n  }\n}\n' }
    ],
    testCases: [
      { stdin: '5 3\n', expectedStdout: '15 16', isHidden: false },
      { stdin: '10 4\n', expectedStdout: '40 28', isHidden: true }
    ]
  },
  dsa_valid_parens: {
    exerciseId: 'dsa_valid_parens',
    pathId: 'dsa',
    title: 'Balanced Brackets Using a Stack',
    language: 'python',
    prompt: 'Read a bracket string containing ()[]{}. Print VALID if brackets balance cleanly, else INVALID.',
    hints: [
      'Push opening brackets onto a list stack.',
      'On closing bracket, check stack is non-empty and stack.pop() matches.'
    ],
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 's = input().strip()\n# Check balanced parentheses using a Python list as a LIFO stack\n' }
    ],
    testCases: [
      { stdin: '([{}])\n', expectedStdout: 'VALID', isHidden: false },
      { stdin: '([)]\n', expectedStdout: 'INVALID', isHidden: true }
    ]
  }
};

const CODING_PATHS = [
  {
    pathId: 'fundamentals',
    title: 'Programming Fundamentals',
    level: 'beginner',
    language: 'python',
    summary: 'How computers execute instructions, variables, operators, conditions, loops, functions, lists, strings, and algorithms.',
    modules: [
      {
        moduleId: 'fund_m1',
        title: 'Module 1: Execution Flow, Variables & Decisions',
        lessons: [
          {
            lessonId: 'fund_l1',
            title: '1.1 How Code Executes, Variables & Data Types',
            conceptExplanation: 'A computer reads your code sequentially from line 1 downward. Variables store labeled values (`int`, `float`, `str`, `bool`), while `input()` reads text and `print()` displays output.',
            conceptSteps: [
              {
                title: 'Step 1: Sequential Instruction Execution',
                explanation: 'Unlike reading a paragraph all at once, a CPU runs statements strictly top-to-bottom. Changing variable order changes results!',
                analogy: 'Like following a cooking recipe line-by-line—you must crack eggs before mixing.',
                codeSnippet: 'step = 1\nprint("Step", step)\nstep = step + 1\nprint("Step", step)',
                commonMistake: 'Printing a variable BEFORE assigning a value to it triggers a NameError.'
              },
              {
                title: 'Step 2: Variables & Core Data Types',
                explanation: 'Integers (`42`) hold whole counts, floats (`3.14`) hold decimals, strings (`"SAARTH"`) hold text, and booleans hold `True`/`False`.',
                analogy: 'Named storage jars on a kitchen shelf—the label stays fixed while contents can change.',
                codeSnippet: 'age = 15          # int\npi = 3.14         # float\nname = "Asha"     # str\nis_ready = True   # bool\nprint(name, age + 1)',
                commonMistake: '"5" + "2" gives "52" (string concatenation), whereas 5 + 2 gives 7.'
              },
              {
                title: 'Step 3: Reading User Input & Type Conversion',
                explanation: '`input()` ALWAYS returns text (`str`). To do arithmetic, convert it using `int(input())` or `float(input())`.',
                analogy: 'Converting spoken words into numbers before putting them into a calculator.',
                codeSnippet: 'a = int(input())\nb = int(input())\nprint("Sum =", a + b)',
                commonMistake: 'Forgetting int(...) causes TypeError or joined strings like "47" instead of 11.'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'name = "Learner"\nscore = 95\nprint("Welcome", name, "- Next score target:", score + 5)\n' }
            ],
            exerciseId: 'fund_io_sum',
            interactiveActivities: [
              {
                activityId: 'fund_act_1',
                type: 'predict_output',
                question: 'What does `x = 4; x = x + 3; print(x * 2)` output?',
                options: ['8', '11', '14', '7'],
                correctAnswer: '14',
                explanation: 'First x becomes 4 + 3 = 7, then 7 * 2 evaluates to 14.'
              }
            ]
          },
          {
            lessonId: 'fund_l1b',
            title: '1.2 Operators & Conditional Branching (if / elif / else)',
            conceptExplanation: 'Programs make choices using comparison (`==`, `<`, `>=`) and logical (`and`, `or`) expressions inside `if / elif / else` branches.',
            conceptSteps: [
              {
                title: 'Step 1: Arithmetic & Remainder (%) Operators',
                explanation: '`+ - * /` perform standard math, `//` does whole-number floor division, and `%` returns the remainder—vital for even/odd checks!',
                analogy: 'If you split 10 chocolates equally among 3 friends, `10 // 3 = 3` each and `10 % 3 = 1` leftover.',
                codeSnippet: 'n = 15\nprint("Half (float):", n / 2)\nprint("Remainder /2:", n % 2)',
                commonMistake: 'Using single `=` (assignment) instead of `==` (comparison) inside `if` conditions.'
              },
              {
                title: 'Step 2: Making Decisions with if / elif / else',
                explanation: 'Only ONE branch runs—the first condition evaluating to `True`. Indentation marks which lines belong inside each branch.',
                analogy: 'A train track switch routing traffic onto one track based on destination.',
                codeSnippet: 'marks = 78\nif marks >= 90:\n    print("Grade A")\nelif marks >= 60:\n    print("Pass")\nelse:\n    print("Needs Practice")',
                commonMistake: 'Inconsistent indentation (mixing tabs and spaces) raises IndentationError.'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'num = 14\nif num % 2 == 0:\n    print(num, "is EVEN")\nelse:\n    print(num, "is ODD")\n' }
            ],
            exerciseId: 'fund_even_odd',
            interactiveActivities: [
              {
                activityId: 'fund_act_cond',
                type: 'predict_output',
                question: 'What prints when `score = 85` in: `if score >= 90: print("A") elif score >= 80: print("B") else: print("C")`?',
                options: ['A', 'B', 'B and C', 'C'],
                correctAnswer: 'B',
                explanation: '85 fails >= 90, matches >= 80 so "B" runs and remaining else branches are skipped.'
              }
            ]
          }
        ]
      },
      {
        moduleId: 'fund_m2',
        title: 'Module 2: Loops, Functions, Lists & Algorithms',
        lessons: [
          {
            lessonId: 'fund_l2',
            title: '2.1 Loops & Iteration Patterns (for / while)',
            conceptExplanation: 'Loops repeat code cleanly across ranges, lists, or conditions without rewriting duplicate statements.',
            conceptSteps: [
              {
                title: 'Step 1: Counting Loops with for & range(start, stop)',
                explanation: '`range(1, n + 1)` starts at 1 and stops BEFORE `n + 1`, visiting every integer from `1` through `n`.',
                analogy: 'Checking off attendance roll numbers 1, 2, 3... one by one.',
                codeSnippet: 'for i in range(1, 6):\n    print("Count:", i)',
                commonMistake: 'Writing `range(1, n)` misses `n` itself because the upper bound is exclusive.'
              },
              {
                title: 'Step 2: Accumulators & Condition-Based while Loops',
                explanation: 'Keep a running variable (like `total = 0`) before the loop and update `total += i` on each iteration.',
                analogy: 'Dropping coins into a piggy bank step-by-step and checking the running total.',
                codeSnippet: 'total = 0\nfor x in [10, 20, 30]:\n    total += x\nprint("Total:", total)',
                commonMistake: 'Resetting `total = 0` INSIDE the loop wipes previous steps!'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'for i in range(1, 6):\n    print(i)\n' }
            ],
            exerciseId: 'fund_loop_1_10',
            interactiveActivities: [
              {
                activityId: 'fund_act_2',
                type: 'find_bug',
                question: 'Why does `for i in range(1, 10): print(i)` miss printing 10?',
                options: [
                  'range(1, 10) stops before 10 (prints 1..9)',
                  'print() skips multiples of 10',
                  'Loops in Python start at 0 only',
                  'Missing semicolon'
                ],
                correctAnswer: 'range(1, 10) stops before 10 (prints 1..9)',
                explanation: 'Python range(start, stop) excludes stop, so range(1, 11) is needed to include 10.'
              }
            ]
          },
          {
            lessonId: 'fund_l2b',
            title: '2.2 Functions, Lists, Strings & Basic Search',
            conceptExplanation: 'Functions package reusable logic with parameters and `return` values. Lists store ordered collections, and algorithms scan/compare elements systematically.',
            conceptSteps: [
              {
                title: 'Step 1: Defining Reusable Functions with return',
                explanation: '`def` names a block of reusable code. `return` sends the computed value back to the caller so it can be stored or reused.',
                analogy: 'A coffee machine takes beans + water (parameters) and returns coffee—without printing a paper note instead!',
                codeSnippet: 'def double(x):\n    return x * 2\n\nans = double(15)\nprint("Result:", ans)',
                commonMistake: 'Calling `print()` inside a function without `return` yields `None` when stored in a variable.'
              },
              {
                title: 'Step 2: Zero-Based Indexing & Looping Over Lists',
                explanation: 'First item is `arr[0]`, last is `arr[-1]`, and `len(arr)` gives item count.',
                analogy: 'Apartment floors in many countries starting at Ground Floor = 0.',
                codeSnippet: 'scores = [18, 42, 29]\nbest = scores[0]\nfor s in scores:\n    if s > best:\n        best = s\nprint("Best:", best)',
                commonMistake: 'Accessing `arr[len(arr)]` goes 1 slot past the end -> IndexError.'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'def greet(user):\n    return "Hello, " + user\n\nprint(greet("Aarav"))\n' }
            ],
            exerciseId: 'fund_list_max',
            interactiveActivities: [
              {
                activityId: 'fund_act_fn',
                type: 'complete_code',
                question: 'If `nums = [12, 45, 9]`, what index expression gets `45`?',
                options: ['nums[0]', 'nums[1]', 'nums[2]', 'nums.second'],
                correctAnswer: 'nums[1]',
                explanation: 'Zero-based indexing assigns 0 to 12, 1 to 45, and 2 to 9.'
              }
            ]
          }
        ]
      }
    ]
  },
  {
    pathId: 'c_programming',
    title: 'C Programming',
    level: 'beginner',
    language: 'c',
    summary: 'Compiled C program structure, memory types, operators, loops, functions, arrays, strings, pointers, and structs.',
    modules: [
      {
        moduleId: 'c_m1',
        title: 'Module 1: C Program Structure, Types & Control Flow',
        lessons: [
          {
            lessonId: 'c_l1',
            title: '1.1 Headers, main(), Typed Variables & printf/scanf',
            conceptExplanation: 'C compiles directly to fast machine code. You declare exact variable types (`int`, `double`, `char`) and use `<stdio.h>` format specifiers (`%d`, `%f`) for input and output.',
            conceptSteps: [
              {
                title: 'Step 1: Boilerplate & Compilation Entry (`main`)',
                explanation: '`#include <stdio.h>` imports standard I/O (`printf`, `scanf`). Execution ALWAYS begins at `int main(void)` and `return 0;` signals clean exit to the OS.',
                analogy: 'Every building needs a main front entrance (`main()`) and electrical wiring plan (`#include`).',
                codeSnippet: '#include <stdio.h>\n\nint main(void) {\n  printf("Hello C World!\\n");\n  return 0;\n}',
                commonMistake: 'Forgetting a semicolon `;` at the end of any C statement triggers a compiler syntax error.'
              },
              {
                title: 'Step 2: Explicit Types & Format Specifiers',
                explanation: 'Declare `int` for integers (`%d`), `double` for precise decimals (`%lf`), and `char` for single characters (`%c`).',
                analogy: 'Picking exact box sizes before packing—C reserves exact bytes in RAM upfront.',
                codeSnippet: '#include <stdio.h>\nint main(void) {\n  int a = 6, b = 7;\n  printf("Product = %d\\n", a * b);\n  return 0;\n}',
                commonMistake: 'Printing a `double` with `%d` prints corrupted garbage bytes instead of decimals.'
              },
              {
                title: 'Step 3: Reading User Input Safely with `scanf` & `&`',
                explanation: '`scanf("%d %d", &length, &width)` needs the `&` address-of operator so it knows WHERE in memory to store the read integer.',
                analogy: 'Giving a delivery driver your street address (`&x`), not just your name (`x`).',
                codeSnippet: '#include <stdio.h>\nint main(void) {\n  int x = 0;\n  scanf("%d", &x);\n  printf("Twice: %d\\n", x * 2);\n  return 0;\n}',
                commonMistake: 'Omitting `&` before scalar variables in `scanf` leads to memory corruption / crash.'
              }
            ],
            starterFiles: [
              { path: 'main.c', isEntry: true, content: '#include <stdio.h>\n\nint main(void) {\n  int a = 6, b = 7;\n  printf("Product = %d\\n", a * b);\n  return 0;\n}\n' }
            ],
            exerciseId: 'c_hello_vars',
            interactiveActivities: [
              {
                activityId: 'c_act_1',
                type: 'find_bug',
                question: 'In `int x; scanf("%d", x);`, what bug will cause undefined memory behavior or crash?',
                options: [
                  'Missing & address-of operator (&x) in scanf',
                  '%d cannot read positive integers',
                  'int variables cannot be read with scanf',
                  'main must return void'
                ],
                correctAnswer: 'Missing & address-of operator (&x) in scanf',
                explanation: 'scanf writes input to a memory address, so &x must pass the variable pointer.'
              }
            ]
          },
          {
            lessonId: 'c_l1b',
            title: '1.2 Conditions, Loops & Functions in C',
            conceptExplanation: 'Control repetitions with `for`/`while`, handle large integers with `long long` (`%lld`), and organize helper functions cleanly above `main`.',
            conceptSteps: [
              {
                title: 'Step 1: Three-Part `for` Loops in C',
                explanation: '`for (int i = 1; i <= n; i++)` packs initialization (`int i = 1`), test (`i <= n`), and increment (`i++`) cleanly into one header.',
                analogy: 'Car dashboard odometer: reset counter, check distance target, tick forward each lap.',
                codeSnippet: '#include <stdio.h>\nint main(void) {\n  for (int i = 1; i <= 5; i++) printf("%d ", i);\n  return 0;\n}',
                commonMistake: 'Using 32-bit `int` for huge factorials overflows above 2 billion—use `long long` with `%lld`!'
              },
              {
                title: 'Step 2: Functions Returning Values in C',
                explanation: 'Write return type + name + typed parameters (e.g. `int square(int n)`), placing it before `main` or adding a prototype.',
                analogy: 'Declaring input & output sockets before plugging circuits together.',
                codeSnippet: '#include <stdio.h>\nint square(int x) { return x * x; }\nint main(void) {\n  printf("%d\\n", square(9));\n  return 0;\n}',
                commonMistake: 'Integer division `5 / 2` evaluates to `2` in C unless at least one side is `double`.'
              }
            ],
            starterFiles: [
              { path: 'main.c', isEntry: true, content: '#include <stdio.h>\nint main(void) {\n  long long sum = 0;\n  for (int i = 1; i <= 5; i++) sum += i;\n  printf("Sum = %lld\\n", sum);\n  return 0;\n}\n' }
            ],
            exerciseId: 'c_factorial_loop',
            interactiveActivities: [
              {
                activityId: 'c_act_loop',
                type: 'predict_output',
                question: 'What does `int sum = 0; for (int i = 1; i <= 4; i++) sum += i; printf("%d", sum);` print?',
                options: ['4', '6', '10', '15'],
                correctAnswer: '10',
                explanation: '1 + 2 + 3 + 4 = 10.'
              }
            ]
          }
        ]
      },
      {
        moduleId: 'c_m2',
        title: 'Module 2: Arrays, Pointers & Structures',
        lessons: [
          {
            lessonId: 'c_l2a',
            title: '2.1 Contiguous Arrays & C Strings (`char[]`)',
            conceptExplanation: 'C arrays store fixed-size sequential items in adjacent RAM cells (`arr[0]`..`arr[n-1]`). Strings are `char` arrays terminated by `\'\\0\'`.',
            conceptSteps: [
              {
                title: 'Step 1: Declaring & Iterating C Arrays',
                explanation: 'Allocate fixed capacity like `int marks[5] = {80, 92, 74, 88, 95};` and access elements safely with `0 <= i < n`.',
                analogy: 'Lockers numbered 0 through n-1 bolted side by side along one hallway.',
                codeSnippet: '#include <stdio.h>\nint main(void) {\n  int a[3] = {10, 25, 18};\n  for (int i = 0; i < 3; i++) printf("%d\\n", a[i]);\n  return 0;\n}',
                commonMistake: 'C does NOT check out-of-bounds access at runtime—reading `a[3]` touches adjacent memory!'
              }
            ],
            starterFiles: [
              { path: 'main.c', isEntry: true, content: '#include <stdio.h>\nint main(void) {\n  int arr[4] = {8, 25, 14, 3};\n  printf("First=%d Last=%d\\n", arr[0], arr[3]);\n  return 0;\n}\n' }
            ],
            exerciseId: 'c_array_max',
            interactiveActivities: [
              {
                activityId: 'c_act_arr',
                type: 'find_bug',
                question: 'If `int nums[5];`, which index is OUT of bounds?',
                options: ['nums[0]', 'nums[4]', 'nums[5]', 'nums[2]'],
                correctAnswer: 'nums[5]',
                explanation: 'A 5-element array uses indices 0, 1, 2, 3, and 4—index 5 is outside allocated bounds.'
              }
            ]
          },
          {
            lessonId: 'c_l2',
            title: '2.2 Pointers (`*p`, `&x`) & Structures (`struct`)',
            conceptExplanation: 'A pointer stores a RAM address (`int *p = &x;`), letting functions modify caller variables directly. `struct` bundles heterogeneous fields into one custom record.',
            conceptSteps: [
              {
                title: 'Step 1: Addresses (`&`) & Dereferencing (`*`)',
                explanation: '`&x` produces the memory address of `x`; `*p` follows that address to read or overwrite the real value at `&x`.',
                analogy: 'Writing down your friend’s GPS coordinates (`&x`) and visiting the house (`*p`) to paint the door.',
                codeSnippet: '#include <stdio.h>\nint main(void) {\n  int val = 42;\n  int *ptr = &val;\n  *ptr = 99;\n  printf("Updated val = %d\\n", val);\n  return 0;\n}',
                commonMistake: 'Dereferencing an uninitialized pointer causes segmentation faults!'
              },
              {
                title: 'Step 2: Grouping Data with `struct`',
                explanation: '`struct Student { int id; double gpa; };` groups related attributes into one coherent data type.',
                analogy: 'An ID card form combining Photo + Roll No + Grade into a single unit.',
                codeSnippet: '#include <stdio.h>\nstruct Point { int x; int y; };\nint main(void) {\n  struct Point p = {3, 4};\n  printf("(%d, %d)\\n", p.x, p.y);\n  return 0;\n}',
                commonMistake: 'Forgetting the trailing semicolon after `struct { ... };`.'
              }
            ],
            starterFiles: [
              { path: 'main.c', isEntry: true, content: '#include <stdio.h>\nint main(void) {\n  int val = 42;\n  int *ptr = &val;\n  *ptr = 99;\n  printf("Updated val = %d\\n", val);\n  return 0;\n}\n' }
            ],
            exerciseId: 'c_pointer_swap',
            interactiveActivities: [
              {
                activityId: 'c_act_2',
                type: 'predict_output',
                question: 'Given `int a = 5; int *p = &a; *p += 4; printf("%d", a);`, what prints?',
                options: ['5', '4', '9', 'Memory address'],
                correctAnswer: '9',
                explanation: 'Dereferencing *p modifies the value stored at &a, so a becomes 5 + 4 = 9.'
              }
            ]
          }
        ]
      }
    ]
  },
  {
    pathId: 'python',
    title: 'Python Development',
    level: 'beginner',
    language: 'python',
    summary: 'Pythonic collections (lists, tuples, sets, dicts), safe exception handling, OOP classes, and multi-file modules.',
    modules: [
      {
        moduleId: 'py_m1',
        title: 'Module 1: Collections, Dictionaries & Exceptions',
        lessons: [
          {
            lessonId: 'py_l1',
            title: '1.1 Dictionaries, Tuples, Sets & Multi-File Imports',
            conceptExplanation: 'Dictionaries map unique keys to values with instant O(1) lookup, sets eliminate duplicates automatically, and splitting helper functions into `.py` modules keeps projects clean.',
            conceptSteps: [
              {
                title: 'Step 1: Key-Value Dictionaries & Safe `.get()`',
                explanation: 'Store structured pairs (`scores["Asha"] = 92`). Always read optional keys with `scores.get(k, 0)` so missing keys never crash.',
                analogy: 'A real dictionary: look up any word directly instead of scanning from page 1.',
                codeSnippet: 'counts = {}\nfor w in ["pen", "book", "pen"]:\n    counts[w] = counts.get(w, 0) + 1\nprint(sorted(counts.items()))',
                commonMistake: 'Using `counts[w]` before initializing key `w` raises KeyError.'
              },
              {
                title: 'Step 2: Splitting Clean Helper Modules',
                explanation: 'Create a second file `helper.py` in the File Explorer and import it with `from helper import ...` in `main.py`.',
                analogy: 'Keeping math tools in one drawer and main assembly instructions on your desk.',
                codeSnippet: 'from helper import format_grade\nprint(format_grade(92))',
                commonMistake: 'Misspelling the helper filename or creating circular imports.'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'from helper import format_grade\n\nscores = {"Asha": 92, "Ravi": 81}\nfor name, mark in scores.items():\n    print(name, format_grade(mark))\n' },
              { path: 'helper.py', isEntry: false, content: 'def format_grade(score):\n    return "A+" if score >= 90 else "A"\n' }
            ],
            exerciseId: 'py_dict_freq',
            interactiveActivities: [
              {
                activityId: 'py_act_1',
                type: 'complete_code',
                question: 'Which expression safely reads key "math" from dict `marks` with default 0 instead of raising KeyError?',
                options: ['marks.get("math", 0)', 'marks["math"] ?? 0', 'marks.find("math")', 'marks.default("math")'],
                correctAnswer: 'marks.get("math", 0)',
                explanation: 'dict.get(key, default) returns the fallback 0 cleanly when key is absent.'
              }
            ]
          },
          {
            lessonId: 'py_l1b',
            title: '1.2 Exception Handling (`try / except`) & Safe Parsing',
            conceptExplanation: 'Real programs face bad user input and division by zero. Catch specific exceptions (`ValueError`, `ZeroDivisionError`) to respond gracefully instead of crashing.',
            conceptSteps: [
              {
                title: 'Step 1: Guarding Risky Operations with `try / except`',
                explanation: 'Put risky parsing/math inside `try:` and provide distinct recovery responses inside targeted `except` clauses.',
                analogy: 'Putting safety airbags and circuit breakers in place before driving.',
                codeSnippet: 'try:\n    val = int("abc")\nexcept ValueError:\n    print("Please enter digits only!")',
                commonMistake: 'Catching broad bare `except:` silently hides bugs instead of handling exact failure cases.'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'try:\n    print(round(10 / 4, 2))\nexcept ZeroDivisionError:\n    print("ZERO_DIV")\n' }
            ],
            exerciseId: 'py_safe_div',
            interactiveActivities: [
              {
                activityId: 'py_act_exc',
                type: 'find_bug',
                question: 'Which exception occurs when executing `int("hello")` in Python?',
                options: ['ZeroDivisionError', 'ValueError', 'KeyError', 'IndexError'],
                correctAnswer: 'ValueError',
                explanation: 'int() expects valid numeric digits and raises ValueError on non-numeric strings.'
              }
            ]
          }
        ]
      },
      {
        moduleId: 'py_m2',
        title: 'Module 2: Object-Oriented Programming (OOP)',
        lessons: [
          {
            lessonId: 'py_l2',
            title: '2.1 Classes, `__init__`, State & Methods',
            conceptExplanation: 'Classes bundle data (`self.balance`) and behavior (`deposit`, `withdraw`) into reusable objects.',
            conceptSteps: [
              {
                title: 'Step 1: Blueprints (`class`) & Constructors (`__init__`)',
                explanation: '`__init__(self, ...)` initializes each new object instance with its own attributes via `self`.',
                analogy: 'A bank account template—every customer gets an independent balance.',
                codeSnippet: 'class Wallet:\n    def __init__(self, start=0):\n        self.balance = start\n\nw = Wallet(100)\nprint(w.balance)',
                commonMistake: 'Forgetting `self` as the first parameter of every instance method.'
              },
              {
                title: 'Step 2: Protecting State Rules Inside Methods',
                explanation: 'Methods enforce invariants (e.g., disallowing negative deposits or overdraft withdrawals) consistently.',
                analogy: 'An ATM refusing withdrawal if requested cash exceeds available balance.',
                codeSnippet: 'def withdraw(self, amt):\n    if 0 < amt <= self.balance:\n        self.balance -= amt',
                commonMistake: 'Allowing direct external mutation `w.balance -= 9999` bypasses validation rules.'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'class Counter:\n    def __init__(self): self.val = 0\n    def inc(self): self.val += 1\n\nc = Counter()\nc.inc()\nprint(c.val)\n' }
            ],
            exerciseId: 'py_oop_bank',
            interactiveActivities: [
              {
                activityId: 'py_act_oop',
                type: 'explain_code',
                question: 'What does `self` refer to inside a Python class method?',
                options: [
                  'The specific object instance on which the method is called',
                  'A global variable shared by all Python scripts',
                  'The operating system terminal',
                  'Python standard library'
                ],
                correctAnswer: 'The specific object instance on which the method is called',
                explanation: 'self binds attributes and methods to that individual object instance.'
              }
            ]
          }
        ]
      }
    ]
  },
  {
    pathId: 'java',
    title: 'Java & Object-Oriented Programming',
    level: 'intermediate',
    language: 'java',
    summary: 'JDK compilation, strong typing, methods, arrays, classes, encapsulation, inheritance, interfaces, and collections.',
    modules: [
      {
        moduleId: 'java_m1',
        title: 'Module 1: JDK, Methods, Arrays & OOP Design',
        lessons: [
          {
            lessonId: 'java_l1',
            title: '1.1 JDK Compilation, `Main` Entry & Arrays',
            conceptExplanation: 'Java compiles `.java` sources with `javac` into JVM bytecode. Every executable class contains `public static void main(String[] args)`.',
            conceptSteps: [
              {
                title: 'Step 1: Class Structure & Compilation Workflow',
                explanation: 'File name `Main.java` must match `public class Main`. Compiler catches type errors BEFORE execution starts.',
                analogy: 'Inspection checklist before a flight leaves the runway.',
                codeSnippet: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("Java JDK 17 ready!");\n  }\n}',
                commonMistake: 'Naming the file differently from the `public class` name fails compilation.'
              },
              {
                title: 'Step 2: Typed Static Methods & Arrays',
                explanation: 'Arrays (`int[] nums = new int[n]`) store fixed-count primitives and pass cleanly to methods like `sumEvens(nums)`.',
                analogy: 'Pre-numbered trays loaded on a conveyor belt.',
                codeSnippet: 'int[] arr = {2, 4, 7};\nfor (int x : arr) System.out.println(x);',
                commonMistake: 'Using `.length()` with parentheses on an array instead of `.length` property.'
              }
            ],
            starterFiles: [
              { path: 'Main.java', isEntry: true, content: 'public class Main {\n  public static void main(String[] args) {\n    int[] nums = {2, 4, 6};\n    System.out.println("Length = " + nums.length);\n  }\n}\n' }
            ],
            exerciseId: 'java_sum_method',
            interactiveActivities: [
              {
                activityId: 'java_act_1',
                type: 'explain_code',
                question: 'What is the key difference between an interface and a concrete class in Java?',
                options: [
                  'An interface defines a contract of method signatures that implementing classes fulfill',
                  'An interface runs without the JVM',
                  'Interfaces cannot have parameters',
                  'Concrete classes cannot have methods'
                ],
                correctAnswer: 'An interface defines a contract of method signatures that implementing classes fulfill',
                explanation: 'Interfaces decouple behavior contracts from concrete implementations, enabling polymorphism.'
              }
            ]
          },
          {
            lessonId: 'java_l2',
            title: '1.2 Encapsulation, Constructors, Inheritance & Interfaces',
            conceptExplanation: 'Encapsulation hides `private` fields behind public methods (`area()`, `perimeter()`), while inheritance (`extends`) and interfaces (`implements`) enable clean polymorphism.',
            conceptSteps: [
              {
                title: 'Step 1: Private Fields & Constructors (`this`)',
                explanation: 'Mark internal state `private` and initialize safely via constructor `Rectangle(int w, int h) { this.w = w; this.h = h; }`.',
                analogy: 'Sealed thermostat settings accessible only through regulated buttons.',
                codeSnippet: 'class Rectangle {\n  private int w, h;\n  Rectangle(int w, int h) { this.w = w; this.h = h; }\n  int area() { return w * h; }\n}',
                commonMistake: 'Shadowing constructor parameter `w = w;` without `this.w = w;` leaves field `0`!'
              },
              {
                title: 'Step 2: Inheritance, Interfaces & `ArrayList`/`HashMap`',
                explanation: 'Subclasses extend shared logic (`extends`) and dynamic collections (`ArrayList<Integer>`, `HashMap<String, Integer>`) scale automatically beyond fixed arrays.',
                analogy: 'Extendable tool handles that accept specialized attachments (`implements`).',
                codeSnippet: 'import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    ArrayList<String> list = new ArrayList<>();\n    list.add("Java"); list.add("OOP");\n    System.out.println(list);\n  }\n}',
                commonMistake: 'Forgetting `import java.util.*;` when referencing `ArrayList`, `HashMap`, or `Scanner`.'
              }
            ],
            starterFiles: [
              { path: 'Main.java', isEntry: true, content: 'import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    ArrayList<String> topics = new ArrayList<>();\n    topics.add("Encapsulation");\n    topics.add("Interfaces");\n    System.out.println(topics);\n  }\n}\n' }
            ],
            exerciseId: 'java_oop_rect',
            interactiveActivities: [
              {
                activityId: 'java_act_this',
                type: 'find_bug',
                question: 'In constructor `Rectangle(int w) { w = w; }`, why does `this.w` remain `0`?',
                options: [
                  'Without `this.`, `w = w` assigns the parameter back to itself instead of the instance field',
                  'Java constructors cannot take int parameters',
                  'Private fields cannot be set inside constructors',
                  'JVM resets numbers to zero'
                ],
                correctAnswer: 'Without `this.`, `w = w` assigns the parameter back to itself instead of the instance field',
                explanation: 'this.w explicitly references the object field when a parameter shares the same name.'
              }
            ]
          }
        ]
      }
    ]
  },
  {
    pathId: 'web_dev',
    title: 'Web Development (HTML, CSS & JavaScript)',
    level: 'intermediate',
    language: 'web',
    summary: 'Semantic HTML5, accessible forms, CSS Box Model/Flexbox/Grid, DOM events, Fetch API, and LocalStorage.',
    modules: [
      {
        moduleId: 'web_m1',
        title: 'Module 1: HTML Structure, CSS Layout & Interactive DOM',
        lessons: [
          {
            lessonId: 'web_l1',
            title: '1.1 Semantic HTML, CSS Grid & Live DOM Events',
            conceptExplanation: 'HTML structures meaning (`<header>`, `<main>`, `<button>`), CSS lays out responsive grids/cards, and JavaScript brings pages alive through `addEventListener` inside our sandboxed Web Preview.',
            conceptSteps: [
              {
                title: 'Step 1: Semantic HTML & Accessible Controls',
                explanation: 'Use native `<main>`, `<section>`, `<label for>`, and `<button>` so screen readers and keyboard Tab navigation work natively.',
                analogy: 'Building a home with clear doors and labeled rooms rather than unlabeled empty boxes.',
                codeSnippet: '<main class="card">\n  <h2>Study Counter</h2>\n  <button id="addBtn">+ Session</button>\n</main>',
                commonMistake: 'Using clickable `<div>` instead of `<button>` breaks keyboard Enter/Space accessibility.'
              },
              {
                title: 'Step 2: CSS Box Model, Flexbox & Responsive Grid',
                explanation: '`padding` creates breathing room inside borders; `margin` separates cards; `display: grid` with `auto-fit` adapts cleanly across phones and laptops.',
                analogy: 'Picture frames (`border`), mat padding inside (`padding`), and wall spacing between frames (`margin`).',
                codeSnippet: '.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }',
                commonMistake: 'Hardcoding wide fixed pixel widths (`width: 900px`) overflows mobile screens!'
              },
              {
                title: 'Step 3: JavaScript DOM Manipulation & Events',
                explanation: '`document.getElementById(...)` grabs an element and `addEventListener("click", ...)` updates `textContent` safely without reloading the page.',
                analogy: 'Wiring light switches (`events`) to ceiling bulbs (`DOM elements`).',
                codeSnippet: 'let n = 0;\ndocument.getElementById("addBtn").addEventListener("click", () => {\n  document.getElementById("count").textContent = ++n;\n});',
                commonMistake: 'Inserting untrusted user strings via `.innerHTML` opens XSS risks—prefer `.textContent` for text.'
              }
            ],
            starterFiles: [
              {
                path: 'index.html',
                isEntry: true,
                content: '<!DOCTYPE html>\n<html>\n<head><meta charset="utf-8"><title>Task Counter</title></head>\n<body>\n  <main class="card">\n    <h2>Interactive Study Counter</h2>\n    <p>Sessions completed: <strong id="count">0</strong></p>\n    <button id="addBtn">+ Complete Session</button>\n  </main>\n</body>\n</html>\n'
              },
              {
                path: 'styles.css',
                isEntry: false,
                content: 'body { font-family: system-ui, sans-serif; background: #fcf8ef; padding: 16px; }\n.card { background: #fff; border: 1px solid #da9461; border-radius: 10px; padding: 16px; max-width: 360px; }\nbutton { background: #b86c39; color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; cursor: pointer; }\n'
              },
              {
                path: 'app.js',
                isEntry: false,
                content: 'let n = 0;\ndocument.getElementById("addBtn").addEventListener("click", () => {\n  n += 1;\n  document.getElementById("count").textContent = n;\n  console.log("Session logged:", n);\n});\n'
              }
            ],
            exerciseId: 'web_calc_check',
            interactiveActivities: [
              {
                activityId: 'web_act_1',
                type: 'find_bug',
                question: 'Why does `<nav>` + `<main>` + `<button>` beat using clickable `<div>` tags for interactive menus?',
                options: [
                  'Semantic HTML gives screen-reader roles and keyboard Enter/Space focus automatically',
                  'Div tags cannot render background colors',
                  'Buttons run Python natively',
                  'CSS Grid ignores divs'
                ],
                correctAnswer: 'Semantic HTML gives screen-reader roles and keyboard Enter/Space focus automatically',
                explanation: 'Semantic HTML elements are essential for keyboard navigation and accessible design.'
              }
            ]
          },
          {
            lessonId: 'web_l2',
            title: '1.2 JavaScript Logic, Async Fetch & State Functions',
            conceptExplanation: 'Pure JavaScript business logic (calculating discounts, formatting INR/decimals, validating forms, async `fetch` + `localStorage`) keeps web UIs reliable and testable.',
            conceptSteps: [
              {
                title: 'Step 1: Pure Calculation Functions & Precision (`toFixed`)',
                explanation: 'Keep math in pure JS functions (`price * (1 - disc / 100)`) and format currency cleanly with `.toFixed(2)`.',
                analogy: 'Separating the kitchen calculator from the restaurant menu.',
                codeSnippet: 'const finalPrice = (p, d) => (p * (1 - d / 100)).toFixed(2);\nconsole.log(finalPrice(1000, 15));',
                commonMistake: 'Forgetting `Number(...)` leaves HTML `<input>` values as strings (`"100" + "50" -> "10050"`).'
              }
            ],
            starterFiles: [
              {
                path: 'main.js',
                isEntry: true,
                content: 'const fs = require("fs");\nconst lines = fs.readFileSync(0, "utf8").trim().split(/\\s+/);\nconst price = Number(lines[0] || 1000);\nconst disc = Number(lines[1] || 15);\nconsole.log((price * (1 - disc / 100)).toFixed(2));\n'
              }
            ],
            exerciseId: 'web_calc_check',
            interactiveActivities: [
              {
                activityId: 'web_act_js',
                type: 'predict_output',
                question: 'What does `Number("200") + 50` evaluate to in JavaScript?',
                options: ['"20050"', '250', 'NaN', '"250"'],
                correctAnswer: '250',
                explanation: 'Number("200") converts text to numeric 200 before adding 50.'
              }
            ]
          }
        ]
      }
    ]
  },
  {
    pathId: 'dsa',
    title: 'Data Structures & Algorithms',
    level: 'advanced',
    language: 'python',
    summary: 'Big-O complexity, binary search, stacks, queues, linked lists, trees, hashing, graphs, and dynamic programming.',
    modules: [
      {
        moduleId: 'dsa_m1',
        title: 'Module 1: Asymptotic Complexity, Searching & Stacks',
        lessons: [
          {
            lessonId: 'dsa_l1',
            title: '1.1 Big-O Time Complexity & Binary Search',
            conceptExplanation: 'Analyze efficiency using Big-O (`O(1)`, `O(log n)`, `O(n)`, `O(n²)`). Binary Search locates targets in sorted arrays in O(log n) steps by halving the search window repeatedly.',
            conceptSteps: [
              {
                title: 'Step 1: Why Big-O Scaling Matters',
                explanation: 'On 1,000,000 elements, an `O(n)` scan inspects up to 1,000,000 items whereas `O(log n)` inspects at most ~20!',
                analogy: 'Opening a sorted 1,000-page dictionary in the middle rather than flipping from page 1.',
                codeSnippet: 'def binary_search(arr, target):\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target: return mid\n        elif arr[mid] < target: lo = mid + 1\n        else: hi = mid - 1\n    return -1\nprint(binary_search([2,5,8,12,16], 12))',
                commonMistake: 'Using `while lo < hi` instead of `lo <= hi` can miss the final 1-element check!'
              }
            ],
            starterFiles: [
              {
                path: 'main.py',
                isEntry: true,
                content: 'def binary_search(arr, target):\n    lo, hi = 0, len(arr) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if arr[mid] == target:\n            return mid\n        elif arr[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n\nprint(binary_search([2, 5, 8, 12, 16], 12))\n'
              }
            ],
            exerciseId: 'dsa_binary_search',
            interactiveActivities: [
              {
                activityId: 'dsa_act_1',
                type: 'predict_output',
                question: 'What is the maximum number of steps Binary Search takes on a sorted array of 1,024 elements?',
                options: ['512', '100', '11', '1024'],
                correctAnswer: '11',
                explanation: 'Because 2^10 = 1024, halving the interval at most ~log2(N) + 1 = 11 steps locates or eliminates the target.'
              }
            ]
          },
          {
            lessonId: 'dsa_l2',
            title: '1.2 Stacks (LIFO), Queues (FIFO), Trees & Hashing',
            conceptExplanation: 'Stacks serve Last-In First-Out operations (undo history, bracket matching, call stacks); queues serve First-In First-Out; hash maps give O(1) lookups.',
            conceptSteps: [
              {
                title: 'Step 1: Stack Invariant for Balanced Parentheses',
                explanation: 'Push opening brackets `( [ {` onto a list (`stack.append(ch)`). When a closing bracket arrives, pop and confirm it matches the matching opener.',
                analogy: 'Stacking dinner plates—you can only lift the top plate added most recently.',
                codeSnippet: 'pairs = {")": "(", "]": "[", "}": "{"}\nstack = []\nfor ch in "([{}])":\n    if ch in "([{": stack.append(ch)\n    elif not stack or stack.pop() != pairs[ch]: print("INVALID")',
                commonMistake: 'Forgetting to check `len(stack) == 0` at the end misses unclosed openers like `"((("`!'
              }
            ],
            starterFiles: [
              { path: 'main.py', isEntry: true, content: 'def is_valid(s):\n    pairs = {")": "(", "]": "[", "}": "{"}\n    st = []\n    for c in s:\n        if c in "([{": st.append(c)\n        elif not st or st.pop() != pairs[c]: return False\n    return len(st) == 0\nprint("VALID" if is_valid("([{}])") else "INVALID")\n' }
            ],
            exerciseId: 'dsa_valid_parens',
            interactiveActivities: [
              {
                activityId: 'dsa_act_stack',
                type: 'explain_code',
                question: 'Why does a Stack check `([)]` cleanly where simple counting of `(` and `)` fails?',
                options: [
                  'Counting ignores bracket nesting order, while a Stack verifies the most recent opener matches',
                  'Stacks run in O(n^2) time',
                  'Python strings cannot count characters',
                  'FIFO queues reject parentheses'
                ],
                correctAnswer: 'Counting ignores bracket nesting order, while a Stack verifies the most recent opener matches',
                explanation: 'Counts of ( and ) balance in "([)]", yet nesting order is invalid—a LIFO stack catches that immediately.'
              }
            ]
          }
        ]
      }
    ]
  }
];

const FUTURE_CODING_PATHS = [
  { pathId: 'cpp', title: 'C++ STL Systems Track', status: 'coming_soon', summary: 'C++17 templates, vectors, and competitive algorithms (sandbox compiler ready).' },
  { pathId: 'go', title: 'Go Backend Services', status: 'coming_soon', summary: 'Planned future module.' },
  { pathId: 'sql', title: 'SQL & Relational Databases', status: 'coming_soon', summary: 'Planned future module.' },
  { pathId: 'typescript_react', title: 'TypeScript, React & Node.js', status: 'coming_soon', summary: 'Planned future module.' }
];

const CODING_PROJECTS = [
  {
    projectSpecId: 'proj_cli_calculator',
    title: 'Multi-Operation Scientific Calculator',
    level: 'beginner',
    language: 'python',
    objective: 'Build a reusable console calculator handling +, -, *, /, power, and division-by-zero safety.',
    requirements: ['Create separate helper functions for operations', 'Validate invalid operators gracefully', 'Prevent division by zero without crashing'],
    expectedOutput: 'Reads operator + two numbers and displays formatted arithmetic result.',
    architecture: 'Two-file modular Python project (`main.py` CLI loop + `ops.py` pure math functions).',
    steps: ['Implement arithmetic functions in ops.py', 'Import ops into main.py', 'Test zero division edge cases in STDIN'],
    completionCriteria: 'Runs without error on +, -, *, / inputs and handles zero denominator.',
    starterFiles: [
      { path: 'main.py', isEntry: true, content: 'from ops import calculate\n\na = float(input("First number: "))\nop = input("Operator (+ - * /): ").strip()\nb = float(input("Second number: "))\nprint("Result:", calculate(a, op, b))\n' },
      { path: 'ops.py', isEntry: false, content: 'def calculate(a, op, b):\n    if op == "+": return a + b\n    if op == "-": return a - b\n    if op == "*": return a * b\n    if op == "/": return "Error: Division by zero" if b == 0 else a / b\n    return "Unknown operator"\n' }
    ]
  },
  {
    projectSpecId: 'proj_web_portfolio',
    title: 'Responsive Personal Portfolio Page',
    level: 'beginner',
    language: 'web',
    objective: 'Design a clean semantic HTML + CSS Flexbox/Grid portfolio showcasing projects and a working theme toggle.',
    requirements: ['Semantic <header>, <main>, <section> tags', 'Responsive Grid project cards', 'Working JS dark/warm toggle button'],
    expectedOutput: 'Renders live inside Web Sandbox with responsive cards and DOM event feedback.',
    architecture: 'index.html + styles.css + app.js',
    steps: ['Structure sections cleanly in HTML', 'Style responsive grid in CSS', 'Wire DOM click handler in app.js'],
    completionCriteria: 'Interactive theme toggle updates styles cleanly with zero console errors.',
    starterFiles: [
      { path: 'index.html', isEntry: true, content: '<!DOCTYPE html><html><head><meta charset="utf-8"><title>My Portfolio</title></head><body><header><h1>My Coding Portfolio</h1><button id="themeBtn">Toggle Contrast</button></header><main class="grid"><article class="box"><h3>Project 1</h3><p>CLI Calculator</p></article><article class="box"><h3>Project 2</h3><p>Habit Tracker</p></article></main></body></html>' },
      { path: 'styles.css', isEntry: false, content: 'body{font-family:system-ui;margin:0;padding:18px;background:#fcf8ef;color:#1f1914}body.dark{background:#1f1914;color:#f5efe4}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-top:14px}.box{padding:14px;border:1px solid #da9461;border-radius:8px}' },
      { path: 'app.js', isEntry: false, content: 'document.getElementById("themeBtn").addEventListener("click", () => { document.body.classList.toggle("dark"); });' }
    ]
  },
  {
    projectSpecId: 'proj_web_todo_expense',
    title: 'Interactive Expense & To-Do Tracker App',
    level: 'intermediate',
    language: 'web',
    objective: 'Build an interactive browser app using arrays, DOM rendering, LocalStorage persistence, and input validation.',
    requirements: ['Add items dynamically to state array', 'Compute live total', 'Delete completed entries'],
    expectedOutput: 'Interactive list UI updating total INR / item count in real time.',
    architecture: 'HTML form + state array + render() loop in app.js.',
    steps: ['Define items state array', 'Implement renderList() updating DOM', 'Wire add/delete events'],
    completionCriteria: 'Adding and removing items updates the DOM and running total accurately.',
    starterFiles: [
      { path: 'index.html', isEntry: true, content: '<!DOCTYPE html><html><body><h2>Expense Tracker</h2><form id="f"><input id="lbl" placeholder="Item" required><input id="amt" type="number" placeholder="INR" required><button>Add</button></form><p>Total: ₹<span id="tot">0</span></p><ul id="list"></ul></body></html>' },
      { path: 'styles.css', isEntry: false, content: 'body{font-family:system-ui;padding:16px;background:#fcf8ef}li{margin:6px 0}' },
      { path: 'app.js', isEntry: false, content: 'const items=[];const render=()=>{document.getElementById("list").innerHTML=items.map((x,i)=>`<li>${x.lbl}: ₹${x.amt} <button onclick="rem(${i})">x</button></li>`).join("");document.getElementById("tot").textContent=items.reduce((s,x)=>s+x.amt,0);};window.rem=(i)=>{items.splice(i,1);render();};document.getElementById("f").addEventListener("submit",e=>{e.preventDefault();items.push({lbl:lbl.value,amt:Number(amt.value)});e.target.reset();render();});' }
    ]
  },
  {
    projectSpecId: 'proj_fullstack_roadmap',
    title: 'Auth, REST API & Deployment Capstone Guide',
    level: 'advanced',
    language: 'javascript',
    objective: 'Design and verify REST payload validation + token hashing workflow locally (note: multi-server DB + deployment runs on your local VS Code environment).',
    requirements: ['Validate user input schema cleanly', 'Never store plain-text secrets', 'Structure modular routes/services + README deployment steps'],
    expectedOutput: 'Complete backend architecture blueprint + validator script tested on STDIN.',
    architecture: 'Modular Node/Express routes -> controllers -> services -> DB models (matching SAARTH architecture) + Docker/Render deployment checklist.',
    steps: ['Complete Set Up Your Developer Workspace', 'Write modular validator logic below', 'Follow local GitHub + deployment checklist in README'],
    completionCriteria: 'Validates sample payloads cleanly and logs architecture checklist.',
    starterFiles: [
      { path: 'main.js', isEntry: true, content: 'const fs = require("fs");\nconst raw = fs.readFileSync(0, "utf8").trim() || \'{"email":"stu@example.com","role":"student"}\';\nconst payload = JSON.parse(raw);\nconst valid = Boolean(payload.email && payload.email.includes("@") && ["student","teacher"].includes(payload.role));\nconsole.log(valid ? "VALID_API_PAYLOAD" : "INVALID_PAYLOAD");\n' }
    ]
  }
];

const DEV_SETUP_MODULE = {
  moduleId: 'dev_setup',
  title: 'Set Up Your Developer Workspace',
  privacyNotice: 'SAARTH never asks for or stores external GitHub or platform passwords. External accounts are optional for all core SAARTH lessons; students under 13–18 should set up external accounts with parent/guardian guidance.',
  concepts: [
    { id: 'ide_concept', title: '1. What an IDE, Compiler, Interpreter & Runtime Do', summary: 'An IDE (VS Code) combines code editor + terminal + debugger. Compilers (GCC, javac) translate source before execution; interpreters/runtimes (Python, Node.js) execute instructions directly.' },
    { id: 'path_concept', title: '2. PATH & Environment Variables', summary: 'PATH tells your OS terminal which folders hold `python`, `gcc`, `javac`, `git`, and `node` executables so commands work from any project directory.' },
    { id: 'git_basics', title: '3. Repositories, Commits, GitHub & Deployment', summary: 'Git snapshots project changes (`git init`, `git add .`, `git commit -m "init"`). GitHub hosts backups remotely (`git push`). Adding a clear README.md lets others install and deploy your app.' }
  ],
  osGuides: {
    windows: [
      { stepId: 'win_vscode', label: 'Install Visual Studio Code (Windows x64 installer, tick "Add to PATH")' },
      { stepId: 'win_runtime', label: 'Install Python 3 / OpenJDK / MSYS2 GCC and verify in PowerShell (`python --version`, `git --version`)' },
      { stepId: 'win_folder', label: 'Create `Documents\\projects\\first-app` and open folder in VS Code (`code .`)' },
      { stepId: 'win_ext', label: 'Install VS Code Extensions (Python, C/C++, ESLint) and open Integrated Terminal (`Ctrl + ~`)' },
      { stepId: 'win_git', label: 'Optional GitHub Account (use 2FA + parent guidance if minor): run `git init`, add `README.md`, `git commit`, push first repository' }
    ],
    macos: [
      { stepId: 'mac_vscode', label: 'Install VS Code (Drag to Applications, run "Shell Command: Install code command in PATH")' },
      { stepId: 'mac_runtime', label: 'Install Xcode Command Line Tools (`xcode-select --install`) & Homebrew (`brew install python openjdk`)' },
      { stepId: 'mac_folder', label: 'Create `~/Projects/first-app`, open Terminal (`Cmd + J` in VS Code) and run `python3 main.py`' },
      { stepId: 'mac_ext', label: 'Install VS Code Extensions & verify `~/.zshrc` PATH exports cleanly' },
      { stepId: 'mac_git', label: 'Configure `git config --global user.name` & create first GitHub repo with `README.md`' }
    ],
    linux: [
      { stepId: 'lin_vscode', label: 'Install VS Code via `.deb`/`.rpm` or official apt/dnf package' },
      { stepId: 'lin_runtime', label: 'Install compilers/runtimes via `sudo apt install build-essential python3 default-jdk git`' },
      { stepId: 'lin_folder', label: 'Create `~/projects/first-app`, compile/run with `gcc main.c -o app && ./app`' },
      { stepId: 'lin_ext', label: 'Enable Git & language extensions in VS Code and inspect project tree' },
      { stepId: 'lin_git', label: 'Set up SSH key / GitHub repository with `README.md` & deployment notes' }
    ]
  }
};

// ---------------- FINANCE STUDIO CATALOG ----------------

const FINANCE_MODULES = [
  {
    moduleId: 'fin_m1_money',
    order: 1,
    level: 'beginner',
    title: 'Module 1 — Understanding Money & Budgeting',
    topics: ['Income', 'Expenses', 'Needs vs Wants', 'Budgeting', 'Saving', 'Emergency Funds', 'Financial Goals'],
    explanation: 'Personal finance starts with separating essential Needs (housing, groceries, school fees) from discretionary Wants, building a 3–6 month Emergency Fund before taking market risk, and setting concrete time-bound goals.',
    simulatorType: 'budget_game',
    conceptCheck: {
      activityId: 'fin_chk_1',
      question: 'Why does a healthy budget allocate Emergency Savings BEFORE high-risk investing?',
      options: [
        'Unexpected expenses would otherwise force borrowing or selling investments at a loss',
        'Banks require 100% cash before opening any school account',
        'Emergency funds pay 40% guaranteed monthly returns',
        'Needs and wants cost the exact same amount'
      ],
      correctAnswer: 'Unexpected expenses would otherwise force borrowing or selling investments at a loss',
      explanation: 'A liquid emergency cushion protects your long-term goals from sudden shocks like medical bills or device repairs.'
    }
  },
  {
    moduleId: 'fin_m2_banking',
    order: 2,
    level: 'beginner',
    title: 'Module 2 — Banking Fundamentals & Inflation',
    topics: ['Bank Accounts', 'Savings Accounts', 'Fixed Deposits', 'Interest', 'Inflation', 'Digital Payments safety'],
    explanation: 'Savings accounts offer high liquidity with modest interest; Fixed Deposits (FDs) lock money for higher fixed interest. Always compare interest earned against Inflation—if prices rise 6% per year while money earns 3%, real purchasing power falls!',
    simulatorType: 'interest_inflation',
    conceptCheck: {
      activityId: 'fin_chk_2',
      question: 'If ₹10,000 sits in cash earning 0% while annual inflation is 6%, what happens after 5 years?',
      options: [
        'Its nominal note value stays ₹10,000, but its real purchasing power shrinks noticeably',
        'Its purchasing power increases by 30%',
        'Inflation only affects foreign currencies',
        'Nominal amount doubles automatically'
      ],
      correctAnswer: 'Its nominal note value stays ₹10,000, but its real purchasing power shrinks noticeably',
      explanation: 'Inflation raises prices over time, reducing what the same nominal ₹10,000 can actually buy.'
    }
  },
  {
    moduleId: 'fin_m3_investing',
    order: 3,
    level: 'beginner',
    title: 'Module 3 — Understanding Investing, Risk & Compounding',
    topics: ['Saving vs Investing', 'Risk and Return', 'Diversification', 'Horizon', 'Liquidity', 'Compounding', 'Volatility'],
    explanation: 'Saving preserves capital for short-term needs; investing commits money across longer horizons aiming to beat inflation. Higher potential return always carries higher short-term volatility—diversification spreads risk across assets.',
    simulatorType: 'risk_return_game',
    conceptCheck: {
      activityId: 'fin_chk_3',
      question: 'What role does Diversification play when building an investment plan?',
      options: [
        'Spreads capital across varied assets so one sector drop does not wipe out the entire portfolio',
        'Eliminates all possibility of price declines permanently',
        'Guarantees fixed monthly payouts on equity',
        'Doubles brokerage returns overnight'
      ],
      correctAnswer: 'Spreads capital across varied assets so one sector drop does not wipe out the entire portfolio',
      explanation: 'Diversification reduces concentration risk; it does not eliminate market risk entirely.'
    }
  },
  {
    moduleId: 'fin_m4_mutual_funds',
    order: 4,
    level: 'intermediate',
    title: 'Module 4 — Mutual Funds (NAV, Expense Ratio & Types)',
    topics: ['AMCs', 'Fund Managers', 'Equity/Debt/Hybrid/Index Funds', 'NAV', 'Expense Ratio', 'Riskometer', 'Benchmark', 'Direct vs Regular', 'Growth vs IDCW'],
    explanation: 'Mutual funds pool money managed by an AMC to invest across diversified securities. Key terms: NAV (per-unit value), Expense Ratio (annual management fee—lower in Direct/Index plans), Riskometer (low to very high risk), and Growth (reinvests gains) vs IDCW (distributes payouts).',
    simulatorType: 'mutual_funds',
    conceptCheck: {
      activityId: 'fin_chk_4',
      question: 'Why does a Direct Plan of the same mutual fund generally show a slightly higher long-term value than a Regular Plan?',
      options: [
        'Direct plans have a lower expense ratio because distributor commissions are not deducted',
        'Direct plans avoid market volatility completely',
        'Regular plans do not track NAV',
        'Direct plans are insured against all equity losses'
      ],
      correctAnswer: 'Direct plans have a lower expense ratio because distributor commissions are not deducted',
      explanation: 'Lower annual expense ratios compound into meaningfully lower fee drag over multi-year horizons.'
    }
  },
  {
    moduleId: 'fin_m5_sip',
    order: 5,
    level: 'intermediate',
    title: 'Module 5 — SIP & Lump-Sum Investing',
    topics: ['SIP Meaning', 'Monthly Investing', 'Lump-Sum', 'Compounding', 'Rupee Cost Averaging', 'Duration Effect', 'Estimated vs Actual Returns'],
    explanation: 'A Systematic Investment Plan (SIP) invests a fixed INR amount monthly regardless of market ups and downs, enabling Rupee Cost Averaging (buying more units when prices dip, fewer when high). Remember: projected SIP curves are strictly mathematical illustrations, NOT guaranteed market returns!',
    simulatorType: 'sip',
    conceptCheck: {
      activityId: 'fin_chk_5',
      question: 'In a volatile market, how does Rupee Cost Averaging work inside a regular monthly SIP?',
      options: [
        'Your fixed monthly ₹ buys more units when NAV dips and fewer units when NAV rises',
        'It locks NAV at one permanent price forever',
        'It refunds losses automatically after 12 months',
        'It requires predicting the exact market bottom daily'
      ],
      correctAnswer: 'Your fixed monthly ₹ buys more units when NAV dips and fewer units when NAV rises',
      explanation: 'Steady contributions smooth average purchase cost across cycles, though final returns still fluctuate with market values.'
    }
  },
  {
    moduleId: 'fin_m6_stocks',
    order: 6,
    level: 'advanced',
    title: 'Module 6 — Stock Market Fundamentals',
    topics: ['Shares', 'Stock Exchanges', 'IPOs', 'Market Indices', 'Price Fluctuations', 'Dividends', 'Basic Statements', 'Single-Stock Risk'],
    explanation: 'A share represents fractional ownership in a company traded on exchanges like NSE/BSE. Indices track baskets of top firms, IPOs raise initial public equity, dividends share profits, and individual stocks carry higher company-specific risk than diversified index funds.',
    simulatorType: 'portfolio',
    conceptCheck: {
      activityId: 'fin_chk_6',
      question: 'Why do individual stocks generally carry higher risk than a broad market index fund?',
      options: [
        'A single company can suffer product failure, debt stress, or management issues',
        'Stock exchanges close for 10 years at a time',
        'Individual stocks never pay dividends',
        'Indices are backed by government guarantees'
      ],
      correctAnswer: 'A single company can suffer product failure, debt stress, or management issues',
      explanation: 'Diversifying across 50+ companies cushions single-company shocks, though market-wide risk remains.'
    }
  },
  {
    moduleId: 'fin_m7_planning',
    order: 7,
    level: 'advanced',
    title: 'Module 7 — Financial Planning & Goal Allocation',
    topics: ['Financial Goals', 'Budget Allocation', 'Inflation-Adjusted Goals', 'Emergency Planning', 'Horizon', 'Risk Tolerance'],
    explanation: 'Goal-based planning matches asset choice to when money is needed: short-term goals (1–3 yrs) favor liquid/debt stability; long-term goals (7+ yrs) balance growth assets, inflation-adjusted targets, and periodic portfolio rebalancing.',
    simulatorType: 'portfolio',
    conceptCheck: {
      activityId: 'fin_chk_7',
      question: 'If you need ₹2,00,000 for college fees in 12 months, which allocation choice is generally more prudent?',
      options: [
        'Keep the money in low-volatility liquid/FD instruments so short-term equity swings do not disrupt the fee deadline',
        'Put 100% into a single high-volatility small-cap stock',
        'Ignore inflation on 10-year goals',
        'Use emergency credit card borrowing intentionally'
      ],
      correctAnswer: 'Keep the money in low-volatility liquid/FD instruments so short-term equity swings do not disrupt the fee deadline',
      explanation: 'Matching investment liquidity and volatility to time horizon prevents forced selling during downturns.'
    }
  }
];

const EDUCATIONAL_MUTUAL_FUNDS = [
  {
    fundId: 'edu_index_50',
    name: 'EduIndex Top-50 Example Fund',
    isEducationalExample: true,
    notRealProduct: true,
    category: 'Index Fund (Equity)',
    objective: 'Tracks a synthetic basket of 50 large established companies passively.',
    assetAllocation: '98% Large-Cap Equity / 2% Cash',
    riskometer: 'Very High Risk (Long Horizon >= 5 yrs)',
    expenseRatioPct: 0.2,
    sampleAnnualizedIllustrationPct: 11.5,
    recommendedHorizon: '5–10+ years',
    liquidity: 'T+2 business days redemption; short-term value fluctuates with market'
  },
  {
    fundId: 'edu_active_equity',
    name: 'EduGrowth Flexi-Cap Example Fund',
    isEducationalExample: true,
    notRealProduct: true,
    category: 'Equity Mutual Fund (Active)',
    objective: 'Fund manager actively selects large, mid, and small companies aiming to beat benchmark.',
    assetAllocation: '95% Diversified Equity / 5% Cash',
    riskometer: 'Very High Risk (Higher volatility in downturns)',
    expenseRatioPct: 1.45,
    sampleAnnualizedIllustrationPct: 12.2,
    recommendedHorizon: '7+ years',
    liquidity: 'T+2 days; possible short-term 1% exit load illustration within 1 year'
  },
  {
    fundId: 'edu_hybrid_balanced',
    name: 'EduBalance 50-50 Hybrid Example',
    isEducationalExample: true,
    notRealProduct: true,
    category: 'Hybrid Balanced Fund',
    objective: 'Combines equity growth potential with debt stability in one rebalanced portfolio.',
    assetAllocation: '50% Equity / 45% High-Grade Debt / 5% Cash',
    riskometer: 'Moderate to High Risk',
    expenseRatioPct: 0.9,
    sampleAnnualizedIllustrationPct: 9.0,
    recommendedHorizon: '3–5 years',
    liquidity: 'Moderate volatility; smoother path than pure equity'
  },
  {
    fundId: 'edu_short_debt',
    name: 'EduSteady Short-Term Debt Example',
    isEducationalExample: true,
    notRealProduct: true,
    category: 'Debt Mutual Fund',
    objective: 'Invests in short-duration government & top-rated corporate debt instruments for lower fluctuation.',
    assetAllocation: '92% Short-Term Debt / 8% Cash Equivalents',
    riskometer: 'Low to Moderate Risk',
    expenseRatioPct: 0.4,
    sampleAnnualizedIllustrationPct: 6.4,
    recommendedHorizon: '1–3 years',
    liquidity: 'High liquidity with lower sensitivity to stock swings (subject to interest-rate changes)'
  }
];

const SYNTHETIC_MARKET_SCENARIOS = {
  baseline_steady: {
    id: 'baseline_steady',
    label: 'Steady Expansion (Baseline Illustration)',
    description: 'Broad earnings grow steadily with moderate inflation.',
    impactsPct: { equity: 12, index: 11, debt: 6.5, cash: 3.5 }
  },
  market_decline: {
    id: 'market_decline',
    label: 'Sharp Market Decline (-22% Equity Shock)',
    description: 'Broad stock market drops sharply over 12 months while high-grade debt and cash cushion losses.',
    impactsPct: { equity: -22, index: -19, debt: 5.5, cash: 3.5 }
  },
  market_growth: {
    id: 'market_growth',
    label: 'Strong Market Rally (+24% Growth Cycle)',
    description: 'Economic upswing lifts equities strongly while fixed-rate debt returns remain modest.',
    impactsPct: { equity: 24, index: 22, debt: 6.0, cash: 3.5 }
  },
  inflation_spike: {
    id: 'inflation_spike',
    label: 'Inflation Spike (9% Price Rise)',
    description: 'High inflation erodes real purchasing power of idle cash and fixed-return holdings.',
    impactsPct: { equity: 6, index: 5.5, debt: 4.5, cash: 3.0 },
    inflationRatePct: 9.0
  },
  rate_hike: {
    id: 'rate_hike',
    label: 'Central Bank Interest Rate Hike',
    description: 'Rising interest rates temporarily pressure growth stocks and existing long-duration bonds.',
    impactsPct: { equity: -6, index: -5, debt: 4.0, cash: 4.8 }
  },
  sector_decline: {
    id: 'sector_decline',
    label: 'Single-Sector Tech/Mid-Cap Slump',
    description: 'Narrow active equity concentration drops more than a broad diversified index.',
    impactsPct: { equity: -16, index: -4, debt: 6.0, cash: 3.5 }
  }
};

function getCodingPathById(pathId) {
  return CODING_PATHS.find((p) => p.pathId === pathId) || null;
}

function getCodingExerciseById(exerciseId) {
  return CODING_EXERCISES[exerciseId] || null;
}

function getCodingProjectSpecById(projectSpecId) {
  return CODING_PROJECTS.find((p) => p.projectSpecId === projectSpecId) || null;
}

function getFinanceModuleById(moduleId) {
  return FINANCE_MODULES.find((m) => m.moduleId === moduleId) || null;
}

module.exports = {
  CODING_PATHS,
  FUTURE_CODING_PATHS,
  CODING_EXERCISES,
  CODING_PROJECTS,
  DEV_SETUP_MODULE,
  FINANCE_MODULES,
  EDUCATIONAL_MUTUAL_FUNDS,
  SYNTHETIC_MARKET_SCENARIOS,
  getCodingPathById,
  getCodingExerciseById,
  getCodingProjectSpecById,
  getFinanceModuleById
};
