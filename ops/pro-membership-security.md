# Pro 会员搜索 — 安全影响说明 + 上线手册

> 对应迁移:`supabase/migrations/017_pro_membership.sql`
> 定价决策(2026-07-11 定稿):**早鸟前 100 名 ¥199/年,之后 ¥365/年;续费同价(锁定入会价)**。key 按年发,到期不自动续。
> 产品红线:**基础搜索永远免费**(SEO/流量命脉);只锁深度:README 全文 · 200 条/页 · 导出 · API(RPC 即 API)。
> 已免费的能力(多词全文、组合筛选)**绝不**重新包装成付费 —— 信任层品牌不吃这个亏。

## ✅ 上线状态(2026-07-11 已激活)

- 迁移 017 已应用生产;假 key→42501、真 key 通过、Python↔PG sha256 哈希一致 全部实测
- 回填完成:**135,044 行 readme_search_vector 全填,0 残留 NULL**,零错误(分块守住 57014 伤疤)
- 深度验证:README 搜 "sandbox escape" = 200 命中 vs 免费层 3 命中(**66× 深度差,付费价值坐实**)
- 修复:pgcrypto digest → 内置 sha256(避开 Supabase extensions schema 陷阱)
- **发首批早鸟命令**:`backend/venv/bin/python ops/issue_member_key.py 真实邮箱 --note 早鸟199`

## RLS / 权限变更审查(Hard Stop 要求)

| 变更 | 内容 | 安全影响 |
|---|---|---|
| 新表 `member_keys` | RLS ENABLE + **零 policy**(deny-all)+ REVOKE anon/authenticated | anon key 读不到任何行;只有 service_role 与 SECURITY DEFINER RPC 可及。**表内只存 sha256 哈希**,库泄露也不暴露可用 key。email 是唯一 PII,同 deny-all 保护 |
| 新 RPC `pro_search` | SECURITY DEFINER + `SET search_path = public` | definer 权限仅用于读 member_keys 校验;返回的仍是 skills(本就公开可读),**没有扩大数据暴露面**。无效 key → 42501,无信息泄露。LIMIT 硬顶 500 防拖库 |
| skills 新列 `readme_search_vector` | 新 tsvector + GIN + 触发器 | 无权限变化;**免费端 `search_vector` 完全不动**,零回归风险 |
| 攻击面结论 | 客户端(含 localStorage 存 key)只是便利层;**唯一强制点在 Postgres** | devtools 绕过前端只会拿到 42501 |

## 上线顺序(分块,勿一把梭)

1. **应用迁移 017**(Supabase SQL Editor 整段跑;DDL 轻,不含大 UPDATE)
2. **回填**(挑低峰、避开 sync 窗口):`python ops/backfill_readme_search_vector.py`(1,500 行/批,逐批 commit,断线自动续,~133K 行预计 20-40 分钟)
3. **验证**:`SELECT pro_search('假key')` 应报 42501;发一把测试 key 后同查应返回行
4. 前端 `/pro/` 页已优雅降级(RPC 不存在/无 key 都显示引导卡),**先发前端不炸**

## 运营流程

- **发 key**:`python ops/issue_member_key.py 会员邮箱 [--note 早鸟199]` → 把 `ash_pro_...` 明文发会员(入会欢迎语),明文不留存
- **撤销**:`python ops/issue_member_key.py --revoke ash_pro_xxx`(泄露/退款场景)
- **API 用法**(就是 RPC,给会员的文档一句话):
  `curl 'https://vknzzecmzsfmohglpfgm.supabase.co/rest/v1/rpc/pro_search' -H 'apikey: <站点公开anon key>' -H 'Content-Type: application/json' -d '{"p_key":"ash_pro_你的key","p_query":"browser automation sandbox"}'`
- key 到期续费 = 重新 issue(旧 key revoke);**续费价 = note 里记录的入会价**(早鸟199 永远 199)。早鸟名额:`SELECT count(*) FROM member_keys WHERE note='早鸟199'` 到 100 停售

### 会员欢迎信模板(三种用法 —— 发信时把 `ash_pro_你的key` 替换成该会员的真 key)

> ⚠️ **安全红线**:真 key 只出现在**发给单个会员的这封信**里。公开页 `/pro/`、git、社媒、文档一律用占位符 `ash_pro_你的key`。真 key 进公开面 = 付费墙当场失效(任何人复制即白嫖),必须 `--revoke` 重发。

```
欢迎加入 Agent Skills Hub Pro 🎉 你的会员 Key:
ash_pro_你的key   ← 换成真 key

三种用法(不用注册、不用登录):

① 网页端:打开 https://agentskillshub.top/pro/,把 Key 粘进输入框,即刻解锁全库深度搜索、社区精选榜、Top3 解读。

② CLI:
ASH_PRO_KEY=ash_pro_你的key npx @agentskillshub/cli search "关键词"

③ MCP(Claude Code):
claude mcp add agentskillshub -e ASH_PRO_KEY=ash_pro_你的key -- npx -y @agentskillshub/mcp
配好后 agent 会自动用 pro_search 工具做全库深度检索。

Key 是你的会员凭证,请勿公开分享。到期续费同价(锁定入会价)。
```

> `/pro/` 页内也内置了这份"三种用法"折叠说明(`ProPage.tsx` 的 `UsageHelp`),同样用占位符 —— 会员登录粘 Key 后照着换即可。

## 权益表(对外口径,jasonzhu.ai/club 用)

| 能力 | 免费 | Pro(前 100 名 ¥199/年,后 ¥365/年,续费锁价) |
|---|---|---|
| 名称/作者/描述/tag 搜索 + 组合筛选 | ✅ | ✅ |
| **README 深度全文检索**(13 万仓库正文命中) | ❌ | ✅ |
| 单页条数 | 20 | **200** |
| **结果导出 CSV / JSON** | ❌ | ✅ |
| **API 调用**(脚本/自动化,curl 即用) | ❌ | ✅ |

## 免费试用改为服务端限额(迁移 034,2026-10-31)

- 之前:`/pro/` 把一把共享会员 key(`VITE_TRIAL_PRO_KEY`)打进公开 JS,"免费 3 次"只记在 localStorage,`pro_search` 不计次。读得到 bundle 的人可以拿这把 key 无限调用 `pro_search`(每次最多 500 条)。
- 现在:没 key 的访客走 `pro_search_trial`(不收 key)。每个 IP 每天 6 次(3 次试用 + 分享奖励 3 次),全站每天 1000 次,每次最多 20 条、不能翻页;超限返回 PT429(HTTP 429,message `trial_exhausted`)。前端试用结果不给导出。
- 新表 `pro_trial_usage`:RLS 开 + 零 policy + REVOKE anon/authenticated,只存 `sha256(ip:日期)` 和计数,不存原始 IP。
- 上线顺序:① SQL Editor 跑 034 ② 推前端 ③ 线上验证试用能搜、同一 IP 第 7 次返回 429 ④ `--revoke` 旧的公共试用 key ⑤ 删掉 GitHub Secret `VITE_TRIAL_PRO_KEY` 和 `frontend/.env` 里那一行。
- 调额度:改 034 里的 `c_per_ip_daily` / `c_global_daily` 常量,`CREATE OR REPLACE` 重跑函数即可。

## 宽泛词搜索超时修复(迁移 035,2026-10-31)

- 原因:`pro_search` / `pro_search_trial` 按 `stars DESC NULLS LAST` 排序,现有 `ix_skills_stars` 是升序,倒着扫只能给出 `NULLS FIRST`,用不上。常见词("mcp" 约 10 万行命中)只能把全部命中行读出来再排序,冷启动 10~14 秒,超过 anon 角色 3 秒的 statement_timeout,返回 500。空查询只按分类/评级筛也是全表排序。
- 修法:两个函数共用 `_pro_search_core`,先用规划器估命中行数:≥ 2,000 行或空查询时允许按 stars 索引倒着走(到 LIMIT 就停);少于 2,000 行沿用 bitmap + 排序。新增 `(category, stars)`、`(security_grade, stars)` 两个索引,带筛选条件时只在该分类/评级里按 stars 走。
- 实测(线上库事务内试跑后回滚):47 个词 × LIMIT 20/200 + 15 种筛选组合,最慢 0.99 秒(含约 0.23 秒网络往返),结果与旧查询一致。
- 权限:两个内部函数 `_pro_search_core`、`_pro_search_match_estimate` 不验 key、不限量,已对 PUBLIC/anon/authenticated REVOKE EXECUTE,只能经由 `pro_search` / `pro_search_trial` 调用。key 校验、试用限额、行数上限、返回列都没变。
- 调参:改 035 里的 `c_index_walk_min`(当前 2,000),`CREATE OR REPLACE` 重跑 `_pro_search_core` 即可。
- 迁移 036:`pro_search`、`pro_search_trial` 两个函数单独把 statement_timeout 设成 8 秒(PostgREST 调用时按函数设置生效,其他 anon 请求仍是 3 秒)。原因是统计信息里没有的中等频率词(估算一律 1,278 行,实际 5k~15k 行)冷启动要 3~6 秒。上线后公开接口复测:22 个冷门词全部 200,'rust' 冷启动 6.3 秒。回退:`ALTER FUNCTION ... RESET statement_timeout`。
- 可选维护:skills 表 19% 死元组、只有 47% 的页是全可见,手动 `VACUUM (ANALYZE) skills;` 会让 bitmap 扫描少读一些堆页。

## 按星数分档检索(迁移 037,2026-10-31)

- 原因:035 按规划器估算二选一,估错时两条路都慢。估算 < 2,000 的词(统计里没有的中频词一律估成 1,278)走"取全部匹配再排序",每个匹配读一页堆:'rust'(实际 10,003 条)LIMIT 200 读 9,993 页,冷启动 3~6 秒。估算 ≥ 2,000 的词按 stars 倒着走、逐行解压 README 的 tsvector(平均压缩后 13 KB,约 6.5 页/行):'resume' 10,500 页、'prompt injection' 10,169 页。带引号的短语 GIN 判断不了词序,每个候选都要解压:'"best practices"' 11.1 秒、'"skill marketplace"' 18.7 秒。
- 修法:新增内部函数 `_pro_search_tier_ids`,按星数分档从高往低找(≥10000、1000–9999、100–999、10–99、3–9、2、1、0),凑够就停。这个函数只允许 bitmap 计划(函数级 `enable_indexscan`/`enable_seqscan` 关掉,不影响调用方),每档是 GIN 和 `ix_skills_stars` 的 BitmapAnd,只读档内的匹配行。库里 53% 的仓库 0 星、约 1% 有 1,000 星以上,所以大多数搜索在前一两档就结束。`_pro_search_core` 只在"不是短语、且估算显示走 1,000 行内就能凑够一页"时才按 stars 走('mcp'、'agent' 这类常见词),其余都走分档。
- 实测(VACUUM (ANALYZE) 之后,在生产事务里装上 037 测完回滚,结果与 035 逐条一致,只有同星数的先后可能不同;页数 = 触碰的缓冲页):'rust' LIMIT 200 从 9,110 页降到 1,174 页(LIMIT 20 降到 181);'prompt injection' 10,169 → 1,309(0.81 → 0.07 秒);'resume' 10,500 → 1,196;'browser automation' 5,824 → 1,460。短语 LIMIT 200:'"best practices"' 7.7 → 0.09 秒(LIMIT 20 时 035 超过 12 秒,037 0.02 秒),'"security audit"' 6.4 → 1.4 秒,'"skill marketplace"' 超过 12 秒 → 4.2 秒。'mcp'、'agent'、'workflow' 等常见词照旧按 stars 走,不变。代价:冷门词多扫几档 GIN('homework' 389 → 1,251 页,0.14 秒),常见短语不再按 stars 走('"agent skill"' LIMIT 200 从 0.02 秒变 0.42 秒)。
- 仍然慢:三个常见词组成、又很少相邻的短语,比如 '"code review agent"',LIMIT 20 约 1.2 秒(035 约 1.0 秒)、LIMIT 200 约 20 秒(035 也一样)。GIN 不存词的位置,只能逐个解压候选,036 的 8 秒超时对它仍然有用。
- 权限:`_pro_search_tier_ids` 不验 key、不限量,已对 PUBLIC/anon/authenticated REVOKE EXECUTE,只在 `_pro_search_core` 里调用。key 校验、试用限额、行数上限、返回列都没变;没有新表、新索引、新 policy。
- 回退:重跑 035 里 `_pro_search_core` 那一段(`CREATE OR REPLACE`)即可;`_pro_search_tier_ids` 留着不用也无害。

## 短语按候选分批检查 + 搜索限时(迁移 038,2026-10-31)

- 原因:037 之后还会超时的只剩"由常见词组成、又很少相邻出现"的带引号短语。GIN 不存词的位置,含全部词的每一行都要解压 README 的 tsvector(约 13 KB)才能确认词序。公开接口实测:'"skill marketplace"' LIMIT 200 冷启动 7.8 秒(036 的上限是 8 秒),'"code review agent"' LIMIT 200 约 20 秒、必失败。
- 修法:① 短语先把词序去掉(`<->` 换成 `&`)在 GIN 里取候选,这一步不解压任何东西;候选按星数从高到低,每次解压 50 个检查词序,凑够就停(新内部函数 `_pro_search_phrase_tier`)。被否定的短语(`-"open source"`)去掉词序会漏行,仍走 037 的做法。② 每次搜索限时 2.5 秒(从这次搜索开始算):到点后不再开新的一档、也不再查下一批候选,直接返回已找到的结果。因为是按星数从高到低找的,返回的就是完整结果的前 N 行,只是更短。
- 实测(生产只读重放新路径,服务端时间;037 能跑完的,结果都与 037 的前 N 行一致):'"code review agent"' LIMIT 20 从 1.2 秒降到 0.45 秒;LIMIT 200 从约 20 秒失败变成 2.6 秒返回 60 行;'"skill marketplace"' LIMIT 200 从 4.2 秒变成 2.5 秒返回 191/200 行(不限时 2.7 秒全部 200 行);其余常见短语 LIMIT 200 都在 0.1~1.3 秒内返回全部 200 行。不带短语的搜索本来就远在时限内,只多了每档前的时间检查。
- 代价:超时的搜索会少给几行,少多少看缓存冷热;换来的是不再在 8 秒处失败。试用搜索能正常返回就会计入每日限额(超时的会把计数一起回滚)。
- 权限:`_pro_search_phrase_tier` 不验 key、不限量,已对 PUBLIC/anon/authenticated REVOKE EXECUTE,只在 `_pro_search_tier_ids` 里调用。`pro_search`、`pro_search_trial`、`_pro_search_core` 都没动;key 校验、试用限额、行数上限、返回列都没变;没有新表、新索引、新 policy。
- 回退:重跑 037 里 `_pro_search_tier_ids` 那一段(`CREATE OR REPLACE`);`_pro_search_phrase_tier` 留着不用也无害。调时限改 038 里的 `c_budget`。

## 试用搜索先查额度、搜完再计数(迁移 040,2026-10-31)

- 原因:`pro_search_trial` 先给计数加 1 再搜索。加 1 用的是 `INSERT ... ON CONFLICT DO UPDATE`,会把这一行锁到整次调用结束;而全站共用一行 `('all', 日期)`,所以每个试用请求在搜索期间都占着这把锁,其他访客的试用请求只能排队。一个慢搜索(038 之后最多约 2.5 秒)就能卡住所有人的试用,同时来一波人就会排队排到 036 的 8 秒超时。
- 修法:搜索前先用普通读查一下是否已到上限(不加锁),到了就直接 429、不搜索;搜索完成后再给本 IP 和全站各加 1,锁只从加 1 那一刻持续到提交,几毫秒。并发时恰好越过上限的请求,加 1 之后还会再检查一次,超了就 429,整次调用(含结果)回滚,和原来一样。
- 实测(本地 Postgres 17 装 034–038,并让每次搜索固定耗时 1 秒):5 个不同 IP 同时试用,修复前依次 1.1/2.1/3.1/4.1/5.1 秒(都在等全站那一行),修复后全部 1.07 秒;20 个同时也都在 1.3 秒内。上限在并发下仍准确:某 IP 已用 5/6 时同时来 3 个 → 1 个成功 2 个 429、计数 6;全站 999/1000 时 3 个新 IP 同时来 → 1 个成功、计数 1000;已到上限的请求 0.05 秒就 429,不会去搜索;同一 IP 连续 8 次 → 6 次成功后 429。
- 权限:只改 `pro_search_trial` 的函数体;签名、返回列、上限(每 IP 每天 6 次、全站每天 1000 次)、429 错误都不变。`CREATE OR REPLACE` 会保留 owner 和 grant,但会替换函数上的 SET 设置,所以 036 的 8 秒 statement_timeout 在 040 里重新写了一遍(上线后已核对 proconfig 里还有它)。没有新表、新索引、新 policy。代价:并发恰好卡在上限时,被拒的那个请求会多跑一次搜索(最多 038 的 2.5 秒)。
- 上线:2026-10-31 12:25 UTC 单事务应用。提交前核对 owner、grant、签名、SECURITY DEFINER 和两项 SET(search_path、statement_timeout=8s)都与 035 版一致,三个内部函数仍不对 anon/authenticated 开放。之后以 anon 身份用文档保留 IP(203.0.113.x)模拟、事务回滚:新 IP 返回 20 行,本 IP 计数 1、全站 +1;已到上限的 IP 直接 429,两个计数都不动。本机走公开接口(当天额度已用完)返回 HTTP 429。
- 回退:重跑 035 里 `pro_search_trial` 那一段,再执行 `ALTER FUNCTION pro_search_trial(text, text, text, int) SET statement_timeout = '8s';`。

## 搜到时限时告诉调用方结果不完整(迁移 042,生产上以 041 的名字执行,2026-10-31)

- 原因:038 之后,搜索用满 2.5 秒会返回已找到的星数最高的那些行,但返回的列没变,调用方不知道结果被截短了。公开接口 '"code review agent"' LIMIT 200 只回来 36 行,网页、CSV/JSON 导出和 API 会员都会当成完整结果。也没法用"行数少于 limit"来判断:真的只有这么多匹配时,看起来一模一样。
- 修法:两个 RPC 每行多一列 `incomplete_results`,同一次调用每行的值都一样(名字沿用 GitHub 搜索 API 的同名字段)。false 表示搜完了;true 表示到了时限(或短语某一档候选超过上限)停了下来,返回的只是已找到的星数最高的那些行,顺序不变,后面可能还有。如果一行都没找到就停了,没有行能带这个标记,而空列表会被当成"没有匹配",所以改为报错 `search_incomplete`(SQLSTATE PT422,经 PostgREST 是 HTTP 422),附改法提示;试用这种失败不计数。常见词走 stars 索引,一次查到 LIMIT,永远是 false。
- 前端(/pro/):结果上方显示琥珀色提示"结果可能不完整:这次搜索到了时间上限,只列出了已找到的星数最高的 N 条。…更容易拿到完整结果。"改法只列这次没用上的:选分类、选评级、去掉引号;三样都用上了,就提示换一个更具体的词。422 和 8 秒超时(57014)显示"这次搜索到了时间上限,还没找到结果,不代表没有匹配",不再是"搜索出错,请重试"。CSV 多一列 incomplete_results,JSON 每行自带这个字段。
- 实测(本地 Postgres 17,装 034–040 后再装 042,用 037/038 的 15 组用例):原样运行时,结果和装 042 前逐行相同,标记全是 false(包括只有 188 条匹配的 zotero LIMIT 200)。把短语每档候选上限改成 20 时,短语用例全部标 true,且都是完整结果的前 N 行。把时限改成 0 时,走分档的全部返回 422,常见词 mcp 照常返回 200 行;试用返回 422 时不计数。四个函数装前装后的 owner、权限、SET、SECURITY DEFINER 都一致,anon 仍调不了内部函数。
- 权限:加列会改返回类型,`CREATE OR REPLACE` 做不到,所以 `_pro_search_tier_ids`、`_pro_search_core`、`pro_search`、`pro_search_trial` 四个函数在同一个事务里 DROP 后重建。重建会重置权限和 SET,迁移里都重新写了:两个 RPC 仍是 SECURITY DEFINER、search_path=public、statement_timeout=8s,anon/authenticated 可执行(PUBLIC、service_role 的执行权来自 public 的默认权限,和现在一样);两个内部函数仍对 PUBLIC/anon/authenticated 撤销执行权。没有新表、新索引、新 policy。
- 上线:2026-10-31 13:05 UTC 单事务应用。提交前核对 6 个搜索相关函数的 owner、权限、SET、SECURITY DEFINER、输入签名都没变,4 个内部函数仍不对外;以 anon 冒烟(回滚):试用 'mcp' 返回 20 行、标记 false,会员接口用错 key 仍是 42501。公开接口(临时会员 key,测完已吊销):'"code review agent"' LIMIT 200 用 3.9 秒返回 24 行、全标 true,同一搜索 offset 200 返回 HTTP 422 search_incomplete;'"skill marketplace"' LIMIT 200 返回 149 行、标 true;'rust'、'mcp' LIMIT 200 和 '"security audit"' 限 claude-skill LIMIT 50 都是满额、标 false。
- 对 API 会员的影响:多一列不影响 MCP(@agentskillshub/mcp)和 CLI(@agentskillshub/cli),它们只取自己用的字段,所以也看不到这个标记。一行都没找到时,它们以前拿到空列表,现在会显示 "pro_search failed (HTTP 422)"。要让它们也显示这个提示,得另改这两个仓库并发布 npm。
- 回退:在同一个事务里 DROP 这四个函数,再依次重跑 038 的 `_pro_search_tier_ids`、037 的 `_pro_search_core`、035 的 `pro_search`、040 的 `pro_search_trial` 定义和对应的 REVOKE,补上 `ALTER FUNCTION pro_search(text, text, text, text, int, int) SET statement_timeout = '8s';`(040 的 trial 定义里已经带了),最后 `NOTIFY pgrst, 'reload schema';`。前端回退到改动前即可;旧前端不认这一列,只是不显示提示。

## 早鸟价结束（Early-bird end，2026-12-05 起）

Pro 前 100 单 $29/年，之后 $49/年（`pro_early_bird_status`，迁移 045；Stripe 端也会限额）。会自己读实时状态的（`useProOffer`）：/pro/ 的价格和支付链接，Pro 榜单页「Go Pro」按钮上的价格（`ProBoardPage.tsx`）。**静态页做不到**：/best/ 的「Pro Deep Search ($29/yr)」、/enterprise/ 的 Pro 档价格和「Go Pro ($29/yr)」都是部署时生成的，看不到实时单数。

售罄那天要做的：把 `frontend/src/lib/pricing.mjs` 里的 `EARLY_BIRD_OPEN` 改成 `false`，提交、部署。所有读 `PRO_LABEL_PRICE` 的短标签（/best/ CTA 条中英文、/enterprise/ 的 Pro 档价格、单位和按钮）一起变成 $49/年。`PRO_PRICE_TEXT`（「前 100 单 $29/年，之后 $49/年」）说的是规则，售罄后仍然成立，不用改。

## 订阅确认信的发信口子（迁移 053，2026-12-10）

起因：12-10 05:08 UTC 有人从外面直接调 `send_verification_email('admin@…', 'aaa')`，我们的 Resend 账号就给 admin 发了一封「Confirm your subscription」，链接是 `/verify-email/?token=aaa`（Jason 点了，验证页报 Invalid verification token）。订阅表里没有这个地址，本机也没有会话调过，是外部在试。查下来是三个口子，网站 JS 里带的 anon key 就够用：

| 口子 | 后果 | 迁移 053 的改法 |
|---|---|---|
| `send_verification_email(邮箱, token)` 是 SECURITY DEFINER，PUBLIC/anon 都能执行 | 谁都能让 noreply@agentskillshub.top 给任意地址发信；token 原样拼进链接，能塞别的链接、做成带我们 SPF/DKIM 的钓鱼信；滥用会烧掉 Resend 额度、连累周报 | 收回 PUBLIC/anon/authenticated 的执行权限，只给 `subscribe()` 内部调；只发 64 位十六进制、且属于该地址待验证记录的 token |
| `subscribe()` 把验证 token 返回给浏览器；退订过的地址谁都能直接恢复 | 替任意地址订阅、再自己验证，双重确认形同虚设 | `subscribe()` 自己生成 token、自己发信，只返回状态；退订过的再订阅要重新确认，确认前保持停用 |
| RLS 策略 `subscribers_anon_insert_only` 允许 anon 直接插入、token 自选 | 不经 `subscribe()` 也能插一条再验证 | 删掉这条策略，`subscribers` 表和序列的权限从 anon/authenticated 收回 |

| 权限变更 | 安全影响 |
|---|---|
| DROP POLICY `subscribers_anon_insert_only` + REVOKE ALL ON `subscribers` FROM anon, authenticated | anon key 对订阅表没有任何直接权限；合法路径全是 SECURITY DEFINER RPC（`subscribe`、`verify_email`、`unsubscribe`，仍对 anon 开放）或 service role（`newsletter_runner.py`、`weekly-scorecard.sh`） |
| REVOKE EXECUTE `send_verification_email` FROM PUBLIC, anon, authenticated | 发信函数从公开 API 上消失 |
| `subscribe()` 不再返回 token；`verify_email()` 确认时同时置 `is_active`、`verified_at` | 调用方读不到别人的信就没法完成验证；确认后的重新订阅自动恢复 |

限流：同一地址 10 分钟内只发一封（新列 `verification_sent_at`）；全站一小时最多 60 封，超了返回 `rate_limited`、不存不发（平时一天几封）。发信失败时订阅照存，清掉发送时间，下次点就重发。

本地实测（Postgres 17，照线上还原表、两条 RLS 策略、Supabase 默认授权和现行 4 个函数）：装 053 前三个口子都能复现（anon 发出 'aaa' 那封、subscribe 返回 token、伪造的行被验证）；装 053 后 16 项断言全过，包括上面三条被拒、订阅只回状态、10 分钟内不重发、过了重发同一 token、退订后再订阅保持停用直到确认、旧格式 token 被换掉、发信失败保留订阅、第 61 封被拒、`verify_email('aaa')` 仍是 invalid_token、`unsubscribe` 仍可调。迁移可重复执行。

上线顺序：先在线上执行 053（含 DROP POLICY，按 CLAUDE.md 要 Jason 明确同意），再合并前端（`supabaseWrite.ts` 不再调 `send_verification_email`）。中间那段时间旧前端多出的那次调用会拿到 42501，它本来就 try/catch 忽略，不会重复发信。上线后核对：anon 调 `send_verification_email` → 42501；anon 直接 INSERT `subscribers` → 拒绝；anon 调 `subscribe('not-an-email')` → invalid_email；再用一个测试地址走一遍真实订阅，看 `net._http_response` 有一条 Resend 回执。

## 结账没完成的记录（迁移 054，2026-12-10）

起因：赞助位留资 #26、#27（thecognitive.io）两次提交表单后都被带到了 Stripe 付款页（PostHog 有 `sponsor_checkout_click`），都没付款，而 Stripe 回调只订阅了付款成功，没人知道。GA 也没记到这两次，因为对方浏览器挡了 GA。

改法：
- Stripe：GoSailGlobal LLC 的回调地址 `we_1UkLEzKxN1pR2MRjW0FOTXsA` 加订阅 `checkout.session.expired`（付款页打开后 24 小时没付）和 `payment_intent.payment_failed`（卡被拒，带原因），一共 4 个事件（2026-12-10 在 Dashboard 里勾选）。BRICKAI LIMITED 的 `we_1Ufw7kC0OZ4h2np2NjXhabpU` 还没加：当前 Stripe 登录下切不到那个账户。
- `stripe-fulfill`（`dropoff.ts`）：每个事件存一行到 `checkout_dropoffs`（`event_id` 主键，Stripe 重发不重复），再给运营邮箱发一封提醒；存储失败回 500 让 Stripe 重试，邮件失败不影响记录；共用账户上别的产品的会话忽略。
- 日报：公开部分列出 7 天内点了结账但 PostHog 里没有对应付款的访客（访客编号只留前 8 位）；带邮箱的明细（`ops/checkout_dropoffs.py`）跟新留资一样只进邮件。

| 权限变更 | 安全影响 |
|---|---|
| 新表 `checkout_dropoffs`，RLS 开、零 policy，REVOKE anon/authenticated | 存客户邮箱（PII），公开的 key 读写不了；只有 service role（回调函数）写、日报用 `SUPABASE_DB_URL` 读 |

不能用 Stripe 自带的放弃结账挽回邮件：官方文档里它只支持接口创建的结账会话（`after_expiration.recovery`），付款链接没有这个参数；收集推广邮件同意的勾选框也只对美国商家和美国客户开放。所以改成运营提醒，由人跟进。
