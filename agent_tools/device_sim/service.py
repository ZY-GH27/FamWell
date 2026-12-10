from datetime import UTC, datetime, timedelta
from typing import Literal


SCENARIOS = Literal['normal', 'single_high', 'sustained_high', 'emergency']


def generate(scenario: SCENARIOS, measured_at: datetime | None = None) -> dict:
    when = measured_at or datetime.now(UTC)
    if when.tzinfo is None:
        raise ValueError('measured_at must include timezone')
    if scenario == 'normal':
        rows = [("blood_pressure_systolic", "收缩压", 122, "mmHg"), ("blood_pressure_diastolic", "舒张压", 78, "mmHg"),
                ("heart_rate", "心率", 72, "次/分"), ("blood_glucose", "血糖", 5.6, "mmol/L"),
                ("weight", "体重", 68.0, "kg"), ("body_temperature", "体温", 36.5, "℃"), ("blood_oxygen", "血氧", 98, "%")]
        times = [when] * len(rows)
    elif scenario == 'single_high':
        rows = [("blood_pressure_systolic", "收缩压", 151, "mmHg"), ("blood_pressure_diastolic", "舒张压", 94, "mmHg"),
                ("heart_rate", "心率", 84, "次/分")]
        times = [when] * len(rows)
    elif scenario == 'sustained_high':
        rows = []
        for offset in (6, 4, 2, 0):
            rows.extend([("blood_pressure_systolic", "收缩压", 151, "mmHg"), ("blood_pressure_diastolic", "舒张压", 94, "mmHg")])
        times = [when - timedelta(days=offset) for offset in (6, 6, 4, 4, 2, 2, 0, 0)]
    else:
        rows = [("blood_pressure_systolic", "收缩压", 185, "mmHg"), ("blood_pressure_diastolic", "舒张压", 112, "mmHg"),
                ("blood_glucose", "血糖", 3.2, "mmol/L"), ("blood_oxygen", "血氧", 88, "%")]
        times = [when] * len(rows)
    return {'scenario': scenario, 'source': 'simulated_device', 'simulated_device': True,
            'measurements': [dict(type=row[0], metric_name=row[1], value=row[2], unit=row[3], source='simulated_device', measured_at=stamp,
                                   measurement_condition={**({'glucose_context': 'random'} if row[0] == 'blood_glucose' else {}),
                                                          **({'symptomatic': True} if scenario == 'emergency' else {})})
                             for row, stamp in zip(rows, times)]}
