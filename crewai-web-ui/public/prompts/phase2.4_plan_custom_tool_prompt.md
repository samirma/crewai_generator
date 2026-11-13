
* **Instruction:** Only use the previously generated document as a source of truth.
* **Objective:** Your task is to generate the complete definition for any custom tools that were identified in the tool selection plan.
* **Output Structure:** The output should be a JSON object with a single key: `custom_tools`.

**Input Data Reference:**
The input is a JSON object containing a `tool_repository` list. You must iterate through this list to find custom tools.
Structure: `tool_repository` -> (list of tasks) -> `tools` -> (list of tools).
For each tool in the `tools` list, check if it contains a `custom_tool` object with `"is_custom_tool": true`.
If found, use the following mapping to generate the output:
- `design_metadata.tool_id`: comes from input `design_metadata.tool_id`
- `design_metadata.task_use_case`: comes from input `design_metadata.task_use_case`
- `class_definition.class_name`: MUST be copied verbatim, byte-for-byte, from the input `custom_tool.class_name`. NEVER derive, rename or normalize it — crew.py imports the class by the input name, so any difference causes an ImportError at runtime.
- `class_definition` (all other fields): Derive the description and logic based on `design_metadata.required_functionality` and `design_metadata.task_use_case`.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "custom_tools": {
      "type": "array",
      "description": "A list of custom tool definitions, used only when `is_custom_tool` is `True`.",
      "items": {
        "type": "object",
        "properties": {
          "design_metadata": {
            "type": "object",
            "properties": {
              "tool_id": {
                "type": "string",
                "description": "The current design_metadata.tool_id."
              },
              "description": {
                "type": "string",
                "description": "A detailed description of the tool's function to better orient its development in Python, including all parameters (described in the 'run_method_parameters' section) and the expected output."
              },
              "task_use_case": {
                "type": "string",
                "description": "The specific use case for this tool as defined in the input."
              }
            },
            "required": ["tool_id", "description", "task_use_case"]
          },
          "class_definition": {
            "type": "object",
            "description": "Defines the necessary arguments for generating the custom tool's class structure.",
            "properties": {
              "class_name": {
                "type": "string",
                "description": "The Python class name, copied verbatim from the input `custom_tool.class_name`."
              },
              "name_attribute": {
                "type": "string",
                "description": "The value for the tool's `name` attribute."
              },
              "description_attribute": {
                "type": "string",
                "description": "The value for the tool's `description` attribute. It should include all parameters (described in the 'run_method_parameters' section) with their types, and the expected output. When a Python dict is used anywhere, always describe its expected keys and value types."
              },
              "run_method_parameters": {
                "type": "array",
                "description": "Defines the parameters for the tool's `_run` method.",
                "items": {
                  "type": "object",
                  "properties": {
                    "name": {
                      "type": "string",
                      "description": "The parameter's name (e.g., \"url\")."
                    },
                    "python_type": {
                      "type": "string",
                      "description": "The parameter's Python type hint (e.g., \"str\")."
                    },
                    "description": {
                      "type": "string",
                      "description": "A description for the argument."
                    }
                  },
                  "required": ["name", "python_type", "description"]
                }
              },
              "run_method_logic": {
                "type": "string",
                "description": "The explanation and requirements for the Python code for the `_run` method."
              }
            },
            "required": ["class_name", "name_attribute", "description_attribute", "run_method_parameters", "run_method_logic"]
          }
        },
        "required": ["design_metadata", "class_definition"]
      }
    }
  },
  "required": ["custom_tools"]
}
```


Your entire response must be a single, valid JSON object conforming to the JSON Schema above (do not include the schema itself). Output raw JSON only — no markdown fences, no comments, no text before or after the JSON.