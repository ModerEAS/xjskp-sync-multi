// 浏览器控制台脚本用到的全局变量声明（只声明「运行时确实存在」的名字）。
//
// 为什么需要：work/probe-*.mjs、work/capture-*.mjs、work/alipay-login-bridge.mjs 不是普通的
// node 模块，而是「在浏览器里跑」的脚本：
//   - 一部分代码直接跑在游戏页面的 console / 页面上下文里（window / document / location / Image）；
//   - 一部分通过宿主（浏览器自动化工具）注入的全局对象 taskSpace 驱动浏览器。
// 这些名字在真实运行环境里存在，只是 tsc 默认（lib 不含 DOM）不认识，会报
// TS2304 / TS2584「找不到名字」。在这里声明一遍即可，不会削弱真正的门禁：
// 本门禁只守 TS2304 / TS2307 / TS2724，而这几类事故的形态是「函数/模块被搬走没 import」，
// 与这里的浏览器全局无关。
//
// 纪律：只允许往这里加「运行环境确实提供」的名字。**不要**为了消错而把项目自己的函数名
// （例如 formatDateTime、formatGoldCount）加进来——那等于把门禁关掉。
// 注意：若将来 lib 里加了 "DOM"，下面这些会变成重复声明，需要一并删掉。

declare var window: any;
declare var document: any;
declare var location: any;
declare var Image: any;
declare var taskSpace: any;
