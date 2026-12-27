#pragma once

#include "HybridQueryResultSpec.hpp"
#include "capi/Column.hpp"
#include "capi/Result.hpp"
#include "types.hpp"
#include <jsi/jsi.h>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace margelo::nitro::rnduckdb {

class HybridQueryResult : public HybridQueryResultSpec {
public:
  // Copies all rows out of DuckDB.
  explicit HybridQueryResult(capi::Result result);

  // For one chunk of a stream.
  HybridQueryResult(std::vector<std::string> columnNames,
                    std::vector<std::string> columnTypes,
                    capi::Rows rows);

  // Properties
  double getRowCount() override;
  double getRowsChanged() override;
  double getColumnCount() override;
  std::vector<std::string> getColumnNames() override;
  std::vector<std::string> getColumnTypes() override;

  // Methods
  ColumnData getColumn(double index) override;
  std::vector<std::unordered_map<std::string, DuckDBValue>> toRows() override;

  size_t getExternalMemorySize() noexcept override;

protected:
  void loadHybridMethods() override;

private:
  // toRows(), but it creates the JavaScript objects directly from the columns.
  jsi::Value toRowsRaw(jsi::Runtime& rt, const jsi::Value& thisVal, const jsi::Value* args,
                       size_t count);

  std::vector<std::string> _columnNames;
  std::vector<std::string> _columnTypes;
  int64_t _rowsChanged = 0;
  capi::Rows _rows;

  static constexpr auto TAG = "QueryResult";
};

} // namespace margelo::nitro::rnduckdb
