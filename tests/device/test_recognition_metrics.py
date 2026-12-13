import unittest
from recognition_metrics import evaluate_pin

class RecognitionTests(unittest.TestCase):
    def test_reject_wrong_branch_and_extra_pins(self):
        case={'restaurants':[{'name':'Fixture Cafe','bounds':[37,-78,38,-77]}]}
        good={'name':'Fixture Cafe','lat':37.2,'lng':-77.4}
        self.assertTrue(evaluate_pin(case,[good]))
        for bad in [{**good,'name':'Different Cafe'},{**good,'lat':55},{**good,'lat':float('nan')},{**good,'lat':True},{**good,'match':{'guess':True}},{**good,'match':{'branchGuess':True}}]:
            self.assertFalse(evaluate_pin(case,[bad]))
        self.assertFalse(evaluate_pin(case,[good,good]))
    def test_multi_restaurant_distinct_assignment(self):
        a={'name':'Cafe A','bounds':[37,-78,38,-77]}
        b={'name':'Cafe B','bounds':[37,-78,38,-77]}
        case={'restaurants':[a,b]}
        pins=[{'name':n,'lat':37.2,'lng':-77.4} for n in ['Cafe B','Cafe A']]
        self.assertTrue(evaluate_pin(case,pins))
        self.assertFalse(evaluate_pin(case,[pins[0],pins[0]]))

if __name__=='__main__': unittest.main()
