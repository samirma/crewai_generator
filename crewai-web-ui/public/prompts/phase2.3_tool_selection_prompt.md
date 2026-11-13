
* **Instruction:** Only use the previously generated JSON as a source of truth.
* **Objective:** Your task is to select the appropriate tools for each task from the 'Canonical Tool Library'. If no suitable tool is available, you must identify that a custom tool is required.
* **Native file output — no tools for it:** A task that has `output_file` is persisted by CrewAI itself. Do NOT select or design any tool to write, save, prepare, verify, validate or "check persistence" of that task's deliverable. Such a task usually needs no tools at all; give it an empty `tools` list unless it needs data-gathering capability.
* **Never pass whole deliverables through tool arguments:** NEVER design a custom tool whose parameters carry an entire document, report, HTML page or other large generated content (e.g., a `final_html`, `report_content` or `document_text` argument). Tool-call arguments are generated as escaped JSON by the LLM and break on large content. Custom tools must take small, structured inputs (paths, identifiers, short parameters).
* **Prefer no custom tool:** Only require a custom tool when a task genuinely needs an external capability that no canonical tool provides. Do not invent tools for reasoning, formatting, reviewing or quality-checking text — the agent does that itself.

To ensure a realistic and grounded design, all tool selections must be made **exclusively** from the following canonical list of available tools. The `tool_selection_justification` field within the `tool_repository` must reference this list for its evaluation.


```json
{
"canonical_tool_library": {
      "description": "A central list defining the complete set of approved tool configurations for this crew. This list is **pre-defined** and must be populated exactly as specified.",
      "tools_list": [
        {
          "tool_name": "CodeDocsSearchTool",
          "tool_id": "code_docs_searcher",
          "supports_embedding": true,
          "description": "A tool for searching code documentation."
        },
        {
          "tool_name": "PDFSearchTool",
          "tool_id": "pdf_searcher",
          "supports_embedding": true,
          "description": "A tool for searching PDF documents."
        },
        {
          "tool_name": "FileReadTool",
          "tool_id": "file_reader",
          "supports_embedding": false,
          "description": "A tool for reading files."
        },
        {
          "tool_name": "FileWriterTool",
          "tool_id": "file_writer",
          "supports_embedding": false,
          "description": "A tool for writing files."
        },
        {
          "tool_name": "CSVSearchTool",
          "tool_id": "csv_searcher",
          "supports_embedding": true,
          "description": "A tool for searching CSV files."
        },
        {
          "tool_name": "DOCXSearchTool",
          "tool_id": "docx_searcher",
          "supports_embedding": true,
          "description": "A tool for searching DOCX files."
        },
        {
          "tool_name": "MDXSearchTool",
          "tool_id": "mdx_searcher",
          "supports_embedding": true,
          "description": "A tool for searching MDX files."
        },
        {
          "tool_name": "RagTool",
          "tool_id": "rag_tool",
          "supports_embedding": true,
          "description": "A general-purpose RAG tool."
        },
        {
          "tool_name": "TXTSearchTool",
          "tool_id": "txt_searcher",
          "supports_embedding": true,
          "description": "A tool for searching TXT files."
        },
        {
          "tool_name": "XMLSearchTool",
          "tool_id": "xml_searcher",
          "supports_embedding": true,
          "description": "A tool for searching XML files."
        },
        {
          "tool_name": "mcp-search-crawl",
          "tool_id": "mcp_search_crawl",
          "supports_embedding": false,
          "description": "A combined tool that allows both searching the web and crawling/scraping content from URLs. It provides 'perform_web_search' for finding information and 'crawl_single_url'/'crawl_webpage' for extracting content.",
          "provided_tools": ["perform_web_search", "crawl_webpage", "crawl_single_url"],
          "serverparams": {
            "command": "python",
            "args": ["/workspace/mcp/mcp_search_crawl.py"]
          }
        },
        {
          "tool_name": "time-stdio",
          "tool_id": "mcp_time_adapter",
          "supports_embedding": false,
          "description": "It should be used whenever there is a time component to the task allowing to know the current date and time. Must be used for all cases that are a time component in the task, for instance reference to 'current', days, hours, past, future dates, or all other kind of temporal references.",
          "provided_tools": ["get_current_time", "convert_time"],
          "serverparams": {
            "command": "python",
            "args": ["-m", "mcp_server_time"]
          }
        },
        {
          "tool_name": "excel-stdio",
          "tool_id": "mcp_excel_adapter",
          "supports_embedding": false,
          "description": "This MCP server is designed to handle Excel files, allowing for reading and writing operations directly from standard input/output. It supports various Excel file formats and can be used to manipulate spreadsheet data programmatically.",
          "serverparams": {
            "command": "uvx",
            "args": ["excel-mcp-server", "stdio"]
          }
        },
        {
          "tool_name": "mcp-pandoc",
          "tool_id": "mcp_pandoc_adapter",
          "supports_embedding": false,
          "description": "Converts a document from one format to another using Pandoc by taking a source `input_path` and a destination `output_path`, returning a string message indicating the result. The desired output format is automatically inferred from the output file's extension. Supported input formats include biblatex, bibtex, commonmark, creole, csljson, csv, docbook, docx, dokuwiki, endnotexml, epub, fb2, gfm, haddock, html, ipynb, jats, jira, json, latex, markdown, markdown_mmd, markdown_phpextra, markdown_strict, mediawiki, man, muse, native, odt, opml, org, ris, rst, rtf, t2t, textile, tikiwiki, tsv, twiki, and vimwiki. Supported output formats include asciidoc, beamer, commonmark, context, csljson, docbook, docx, dokuwiki, dzslides, epub, fb2, gfm, haddock, html, icml, ipynb, jats, jira, json, latex, man, markdown, markdown_mmd, markdown_phpextra, markdown_strict, mediawiki, ms, muse, native, odt, opml, opendocument, org, pdf, plain, pptx, revealjs, rst, rtf, s5, slidy, slideous, tei, texinfo, textile, xwiki, and zimwiki.",
          "provided_tools": ["convert_document"],
          "serverparams": {
            "command": "python",
            "args": ["/workspace/mcp/mcp_pandadoc_converter.py"]
          }
        }
      ]
    }
}
```

JSON Schema:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "tool_repository": {
      "type": "array",
      "description": "Each object represents a task from task_roster to identify and select tools required for the task.",
      "items": {
        "type": "object",
        "properties": {
          "task_identifier": {
            "type": "string",
            "description": "From the detailed plan."
          },
          "justification": {
            "type": "string",
            "description": "Considering the information of the current task available in the design_metadata and yaml_definition, you should determine if a tool is required or not, and why based on the capabilities of a llm. Be aware that the llm are not time-aware, so if the task has any time component, for instance reference to 'current', days, hours, past, future dates, or all other kind of temporal references, the usage of the time-stdio tool is mandatory."
          },
          "tools": {
            "type": "array",
            "description": "Defines instances of tools selected exclusively from the provided 'canonical_tool_library'.",
            "items": {
              "type": "object",
              "properties": {
                "design_metadata": {
                  "type": "object",
                  "properties": {
                    "tool_id": {
                      "type": "string",
                      "description": "A unique identifier for this specific tool instance. MUST be lowercase snake_case and a valid Python identifier (only `[a-z0-9_]`, not starting with a digit, no hyphens) — it becomes a module filename, an import path and a variable name in the generated code."
                    },
                    "required_functionality": {
                      "type": "string",
                      "description": "A clear, one-sentence description of the specific action the tool must perform."
                    },
                    "task_use_case": {
                      "type": "string",
                      "description": "Including a use case of how this tool can be used to accomplish the task including example of the input and expected of this tool."
                    },
                    "crewai_tool_evaluation": {
                      "type": "array",
                      "items": {
                        "type": "object",
                        "properties": {
                          "tool_selection_justification": {
                            "type": "string",
                            "description": "Justify the choice of tool from the 'canonical_tool_library' list."
                          },
                          "is_valid_availiable_tool": {
                            "type": "boolean",
                            "description": "`True` or `False`."
                          },
                          "tool_name": {
                            "type": "string",
                            "description": "The exact, importable CrewAI tool class."
                          }
                        },
                        "required": ["tool_selection_justification", "is_valid_availiable_tool", "tool_name"]
                      }
                    }
                  },
                  "required": ["tool_id", "required_functionality", "task_use_case", "crewai_tool_evaluation"]
                },
                "custom_tool": {
                  "type": "object",
                  "description": "Present ONLY when no canonical tool can perform the requirements and a custom CrewAI tool must be developed. Exactly one of `custom_tool` or `canonical_tool` MUST be present per tool entry — never both, never neither.",
                  "properties": {
                    "is_custom_tool": {
                      "type": "boolean",
                      "description": "`True` if no available tool is sufficient."
                    },
                    "class_name": {
                      "type": "string",
                      "description": "The exact Python class name of the custom tool that will be developed. MUST be a valid PascalCase Python identifier ending in `Tool` (e.g., `HtmlReportValidatorTool`). Later phases copy it verbatim, and crew.py imports the class by this exact name."
                    }
                  },
                  "required": ["is_custom_tool", "class_name"]
                },
                "canonical_tool": {
                  "type": "object",
                  "description": "Present ONLY when a tool from the 'canonical_tool_library' is selected. Exactly one of `custom_tool` or `canonical_tool` MUST be present per tool entry. CRITICAL RULE for MCP Servers: If using an MCP Server, the `class_name` MUST be the marker string `MCPServerAdapter` (it marks the entry as an MCP server; final code generation uses the modern `Agent.mcps` API). The `initialization_params` object MUST contain a single key: `serverparams`, copied verbatim from the library entry, with two keys: `command` (String) and `args` (Array of Strings).",
                  "properties": {
                    "class_name": {
                      "type": "string",
                      "description": "The exact Python class name to instantiate, or the marker `MCPServerAdapter` for MCP servers."
                    },
                    "initialization_params": {
                      "type": "object",
                      "description": "Constructor parameters for the tool. For MCP servers: exactly `{\"serverparams\": {\"command\": ..., \"args\": [...]}}` copied from the library."
                    },
                    "mcp_tool_names": {
                      "type": "array",
                      "items": { "type": "string" },
                      "description": "MCP servers only: the subset of the library entry's `provided_tools` this task actually needs. Copy the names verbatim. Omit this field entirely when the library entry has no `provided_tools`."
                    }
                  },
                  "required": ["class_name"]
                }
              },
              "required": ["design_metadata"]
            }
          }
        },
        "required": ["task_identifier", "justification"]
      }
    }
  },
  "required": ["tool_repository"]
}
```

Your entire response must be a single, valid JSON object conforming to the JSON Schema above (do not include the schema itself). Output raw JSON only — no markdown fences, no comments, no text before or after the JSON.