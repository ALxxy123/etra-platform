import { type LabFile, type LabDefinition } from "./schema";
const f = (name: string, content: string): LabFile => ({ name, content });
// Kept in the schema for historic attempts, but not offered as a working runtime
// until provider/compiler compatibility has passed interactive acceptance tests.
export const frameworkAvailable = (framework: LabDefinition["framework"]) =>
  framework !== "svelte";
export const CODE_EXAMPLES = {
  javascript: [
    f(
      "main.js",
      'const values = [8, 12, 20];\nconsole.log("ETRA · JavaScript");\nconsole.log("المجموع:", values.reduce((sum, value) => sum + value, 0));\n// جرّب input() لقراءة سطر من المدخلات.\n',
    ),
  ],
  typescript: [
    f(
      "main.ts",
      'type Product = { name: string; price: number };\nconst products: Product[] = [{name: "Keyboard", price: 120}, {name: "Mouse", price: 80}];\nconsole.log(products.filter(p => p.price < 100));\n',
    ),
  ],
  python: [
    f(
      "main.py",
      'import csv, io, statistics\nrows = list(csv.DictReader(open("sales.csv", encoding="utf-8")))\nvalues = [int(row["amount"]) for row in rows]\nprint("ETRA · Python")\nprint("Total:", sum(values))\nprint("Average:", statistics.mean(values))\n',
    ),
    f("sales.csv", "city,amount\nRiyadh,120\nJeddah,80\nDammam,160\n"),
  ],
};
export const LINUX_FILES = [
  f(
    "readme.txt",
    'ETRA Linux practice\n1. ls -l\n2. chmod 600 secrets.txt\n3. grep failed auth.log | wc -l\n4. mkdir evidence\n5. echo "investigating" > evidence/report.txt\n',
  ),
  f("secrets.txt", "DEMO_ONLY_NOT_A_REAL_SECRET\n"),
  f(
    "auth.log",
    "09:01 admin 192.0.2.40 failed\n09:02 admin 192.0.2.40 failed\n09:03 alice 192.0.2.10 success\n",
  ),
];
export function frameworkFiles(
  framework: LabDefinition["framework"],
): LabFile[] {
  switch (framework) {
    case "static":
      return [
        f(
          "index.html",
          '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><link rel="stylesheet" href="styles.css"></head><body><main><h1>جرّب الكود داخل إترا</h1><p id="result">اضغط الزر</p><button id="counter">زيادة العداد</button></main><script src="script.js"></script></body></html>',
        ),
        f(
          "styles.css",
          "body{font-family:system-ui;background:#f5f2fc;padding:32px;color:#342153}main{background:white;border-radius:16px;padding:24px}button{background:#5635b7;color:white;padding:12px 24px;border:0;border-radius:8px}",
        ),
        f(
          "script.js",
          'let count=0;\ndocument.querySelector("#counter").onclick=()=>{document.querySelector("#result").textContent="العدد: "+(++count);console.log("count",count);};',
        ),
      ];
    case "react-ts":
      return [
        f(
          "App.tsx",
          'import { useState } from "react";\nexport default function App(){ const [count,setCount]=useState(0); return <main dir="rtl"><h1>ETRA React</h1><button onClick={()=>setCount(count+1)}>العداد: {count}</button></main>; }',
        ),
      ];
    case "vue":
      return [
        f(
          "src/App.vue",
          '<script setup>\nimport { ref } from "vue";\nconst count=ref(0);\n</script>\n<template><main dir="rtl"><h1>ETRA Vue</h1><button @click="count++">العداد: {{ count }}</button></main></template>',
        ),
      ];
    case "angular":
      return [
        f(
          "src/app/app.component.ts",
          'import { Component } from "@angular/core";\n@Component({ selector:"app-root", templateUrl:"./app.component.html", styleUrls:["./app.component.css"] })\nexport class AppComponent { count=0; }',
        ),
        f(
          "src/app/app.component.html",
          '<main dir="rtl"><h1>ETRA Angular</h1><button (click)="count=count+1">العداد: {{ count }}</button></main>',
        ),
        f(
          "src/app/app.component.css",
          "main{font-family:system-ui;padding:24px}",
        ),
      ];
    case "svelte":
      return [
        f(
          "App.svelte",
          '<script>\nlet count = 0;\nfunction increment() { count = count + 1; }\n</script>\n<main dir="rtl"><h1>ETRA Svelte</h1><button on:click={increment}>العداد: {count}</button></main>',
        ),
      ];
    case "solid":
      return [
        f(
          "App.tsx",
          'import { createSignal } from "solid-js";\nexport default function App(){ const [count,setCount]=createSignal(0); return <main dir="rtl"><h1>ETRA Solid</h1><button onClick={()=>setCount(count()+1)}>العداد: {count()}</button></main>; }',
        ),
      ];
    case "vanilla-ts":
      return [
        f(
          "index.ts",
          'import "./styles.css";\nconst root = document.getElementById("app")!;\nroot.innerHTML="<h1>ETRA TypeScript DOM</h1><button>Click</button>";\nlet n:number=0;root.querySelector("button")!.onclick=()=>console.log(++n);',
        ),
      ];
  }
}
