# 客户模块 · MES 接口契约

> 客户主数据的主库在 MES，CRM 只是入口。本文给后续真实对接 MES 的人看：哪些字段归 MES、哪些是 CRM 自己的业务关系、6 个接口的入参出参与错误码。
> 当前实现：`src/mock/mes-customer.js`（MES 模拟）、`src/mock/api.js`（CRM 侧归属与业务动作）。

## 一、字段映射：CRM 表单 ↔ MES 客户档案

CRM 不存客户字段副本（唯一例外是线索上的 `credit_code` 快照），编辑即回写 MES，所以「主从」= 谁说了算。

| CRM 表单字段 | MES 字段 | 主从 | 规则 |
|---|---|---|---|
| （无） | `customerCode` | **MES 主，CRM 只读** | MES 生成 `XN-A→XN-Z→XN-AA` 递增；CRM 不得传入，传了被白名单丢弃 |
| `customerName` | `customerName` | **MES 主，CRM 只读** | 仅首次创建时可填；此后**不可改**（合同/发票口径），改名 → 500 |
| `creditCode` | `creditCode` | MES 主 | 非空即全局唯一（去空格+转大写比较）；重复 → 500 并带出占用方编码 |
| `contactName` / `contactPhone` / `contactEmail` | 同名 | 双方可写 | MES 是唯一存储 |
| `address` | `address` | 双方可写 | 转客户时由线索「省+市+详细地址」拼接 |
| `customerType` | `customerType` | MES 主 | 枚举 `ENTERPRISE`(企业客户) / `INDIVIDUAL`(个人客户)；**与线索的 customer_type（新客户/存量客户）不是一回事** |
| `customerLevel` | `customerLevel` | 双方可写 | 枚举 `A/B/C/L`，创建默认 `L`（待定级） |
| `source` | `source` | MES 主 | 取值同 SOURCE_L1，展示名走字典 |
| `sourceLeadCode` | `sourceLeadCode` | MES 主，CRM 只读 | 首次建档写入（`LD`+leadId），编辑接口拒改 |
| `remark` | `remark` | 双方可写 | 自由备注，不做校验；不参与任何业务判断 |
| — | `valid` | MES 主 | 1 有效 / 0 作废；作废是软删，只走 invalidate 接口 |

## 二、CRM 侧扩展（MES 里没有，也不该有）

这些是「我们公司谁负责这个客户」的业务关系，随人员调动而变，不属于客户主数据。存放在 `data.customerOwnerMap[customerCode]`。

| 字段 | 含义 | 可变性 |
|---|---|---|
| `followOwnerId/Name` | 当前跟进人 | 可变，仅 `transferCustomer` 改，每次写 updateLogs |
| `signOwnerId/Name` | 签单归属（业绩算谁的） | 成单时一次性写入，**之后不变**；转交不动它 |
| `createdBy/Name` | 首次建档人 | 不变 |
| `updateLogs[]` | 归属变更留痕：action / from / to / reason / operatorName / opTime | 只追加 |
| `dup_ignore_reason` | 线索级：登记时命中已有客户但判定「不是同一家」的理由（≥4 字） | 写在**线索**上，不改客户档案 |

## 三、接口清单（同步返回 `{ code, msg, data|rows|total }`）

| 函数 | 入参 | 返回 | 主要错误码 |
|---|---|---|---|
| `listMesCustomers` | `{keyword, pageNum, pageSize, valid}` | `{rows, total}` | 无；`valid` 不传=只看有效，`0`=只看作废，`'ALL'`=全部 |
| `getMesCustomer` | `customerCode` | `{data}` | 500 `客户不存在：xxx` |
| `createMesCustomer` | 除 customerCode 外全部字段 | `{data}`（含新编码） | 500 `社会信用代码已被客户 XN-XXX 占用`（调用方据此走「关联既有客户」）/ 名称空 / 枚举外 |
| `updateMesCustomer` | `{customerCode, ...字段}` | `{data}` | 500 编码不存在 / `客户已作废，不可修改（如需恢复请传 valid=1）` / `来源线索编码由首次建档写入，不可修改` |
| `invalidateMesCustomer` | `{customerCode, reason}` | `{}` | 500 编码不存在 / `该客户已作废`（幂等） |
| `findMesCustomerByPhone` | `phone` | `{rows}` | 无；空号码返回空数组，只查有效客户（精确匹配主联系人电话） |

CRM 入口额外强制的错误码（在 `api.js`，MES 不管）：

| 错误码 | 场景 |
|---|---|
| 500 `客户名称以首次创建为准，不可修改` | `updateCustomer` 传了不同名称 |
| 500 `作废需填写原因（至少 2 个字）` | `invalidateCustomer` reason 为空或 trim 后 <2 字 |
| 403 `当前角色（xx）没有「xx」权限` | 缺 customer.view / create / edit / invalidate / transfer |
| 200 `已关联既有客户 XN-XXX，来源线索独立保留` | 转客户时信用代码已被占用 → **不新建**，线索挂既有编码 |

转客户只认信用代码：`createMesCustomer` 成功 → 新建档案并写签单归属（= 线索当前负责人）；返回「已被占用」→ 关联既有客户、不覆盖既有签单归属、线索来源独立保留；其它错误原样透出，不回落到 CRM 本地建档。
