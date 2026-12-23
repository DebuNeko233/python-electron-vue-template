# 写第一个功能 · 文本统计

目标是在精简首页输入 `你好 Vue`，点击按钮后显示 **6 个字符**。Python 负责计算，Vue 通过现有请求接口读取结果。完成这个功能不需要改动 Main 或 Preload。

从精简项目开始。仍在示例版时，先[移除示例](remove-demo.md)，让 `App.vue` 加载 `HomeView.vue`。以下路径都相对于项目根目录。

## 1. 增加 Python 服务

新建 `backend/src/sample_backend/services/text_stats.py`。

```python
def count_characters(text: str) -> int:
    return len(text)
```

这里按 Python 字符串长度计数，空格也会计入。组合字符和某些表情可能包含多个 Unicode 码点。

## 2. 注册 HTTP 接口

在 `backend/src/sample_backend/api/routes.py` 顶部已有导入旁加入以下两行。

```python
from pydantic import BaseModel, Field
from ..services.text_stats import count_characters
```

在文件末尾追加下面的模型和路由。现有路由已有 `/api` 前缀，不需要再写一次。

```python
class TextInput(BaseModel):
    text: str = Field(min_length=1, max_length=500)


@router.post("/text/stats")
async def text_stats(payload: TextInput) -> dict[str, int]:
    return {"characters": count_characters(payload.text)}
```

## 3. 先验证 Python

新建 `backend/tests/test_text_stats.py`。

```python
from fastapi.testclient import TestClient

from sample_backend.main import create_app


def test_text_stats():
    with TestClient(create_app()) as client:
        response = client.post("/api/text/stats", json={"text": "你好 Vue"})
        assert response.status_code == 200
        assert response.json() == {"characters": 6}
        assert client.post("/api/text/stats", json={"text": ""}).status_code == 422
```

在根目录执行 `pnpm test:backend`。通过后再接页面。如果这里就出现 404，先核对路由前缀和应用工厂。

## 4. 封装前端请求

新建 `src/renderer/src/services/text-stats.ts`。

```ts
export function countCharacters(text: string) {
  return window.desktop.backend.request<{ characters: number }>(
    'POST', '/api/text/stats', { text },
  )
}
```

## 5. 把功能放到首页

将 `src/renderer/src/views/HomeView.vue` 的内容替换为下面的代码。已有自己的页面时，仅合并表单及其状态逻辑，保留 `<slot />` 以显示连接提示。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import type { BackendStatus, BackendState } from '../../../shared/bridge'
import { countCharacters } from '../services/text-stats'

const props = defineProps<{ status: BackendStatus; state: BackendState }>()
const text = ref('你好 Vue')
const result = ref('')
const busy = ref(false)

async function submit() {
  if (!text.value || busy.value || props.status !== 'ready') return
  busy.value = true
  try {
    const data = await countCharacters(text.value)
    result.value = data.characters + ' 个字符'
  } catch {
    result.value = '统计失败，请检查连接并重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="content">
    <h1>文本统计</h1>
    <p>Python {{ status }}</p>
    <slot />
    <form class="card" @submit.prevent="submit">
      <label>输入文本 <input v-model="text" :disabled="busy" maxlength="500" required /></label>
      <button :disabled="busy || status !== 'ready'">统计</button>
      <p role="status">{{ result }}</p>
    </form>
  </main>
</template>
```

## 6. 验收

运行 `pnpm check`，然后运行 `pnpm dev`。等待 HTTP 就绪且 WebSocket 在线，用默认输入点击“统计”，确认显示“6 个字符”。清空后表单应拒绝提交。关闭单独启动的 Python 终端后，页面应显示连接提示。重新启动后端并重连，再统计一次。

若实际功能需要长时间运行，请改用[任务 ID 和实时事件](communication.md)，避免在一个 HTTP 请求里等待整个任务。
